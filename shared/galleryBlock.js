// shared/galleryBlock.js
//
// The website Gallery block's words and buttons over its pictures: one
// implementation for the live site (api/src/views/site/blocks/gallery.eta,
// through siteRenderer.js's `siteBlocks`) and the page builder (GalleryCanvas
// in canvas/dataBlocks.jsx, GalleryEditor), so the preview can't drift from
// what publishes. Plain ESM, no dependencies beyond the other shared modules.
//
// Block data read here (the source, layout and lightbox settings are read by
// the partial and the canvas themselves):
//   overlays       { [media item id]: { text, link, icon, label } } each
//                  picture's own words along its bottom, and a round icon
//                  button in them that goes to `link` (the link picker's
//                  links: an anchor, a pop-up, a page, a web address, tel:,
//                  mailto:). Kept by the picture's Media library id, so it
//                  follows the picture in a category gallery too.
//   overlay_style  shade | dark | light | brand   (GALLERY_OVERLAY_STYLES)
//   overlay_size   sm | md | lg                    the words' size
//   show_captions  the picture's alt text along its bottom when it has no
//                  words of its own
//
//   galleryOverlay(data, item)  -> { text, href, icon, label } or null
//   galleryOverlayLook(data)    -> { bar, text, button } CSS properties
//   galleryIconSvg(key, px)     -> the icon as an <svg> string
//   galleryColumnsAt(cols, px)  -> the columns shown at a width (GALLERY_BREAKS)

import { siteLink } from './links.js'

export const OVERLAY_TEXT_MAX = 140
export const OVERLAY_LABEL_MAX = 60

/** A new picture's words, as the editor starts them. */
export const OVERLAY_DEFAULT = { text: '', link: '', icon: 'arrow', label: '' }

// The action icons: line drawings on a 24 px grid (the shapes of the Lucide
// icons the admin uses, ISC licence), drawn in currentColor. `label` is what
// a screen reader says for the button when no words are given.
export const GALLERY_ICONS = [
  { key: 'arrow',    label: 'Go',            svg: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>' },
  { key: 'calendar', label: 'Book a table',  svg: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>' },
  { key: 'bag',      label: 'Order',         svg: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>' },
  { key: 'menu',     label: 'See the menu',  svg: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>' },
  { key: 'phone',    label: 'Call us',       svg: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>' },
  { key: 'pin',      label: 'Find us',       svg: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>' },
  { key: 'info',     label: 'More about it', svg: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>' },
  { key: 'gift',     label: 'Gift vouchers', svg: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>' },
  { key: 'star',     label: 'Loyalty',       svg: '<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z"/>' },
  { key: 'play',     label: 'Play',          svg: '<path d="M7 4v16l13-8z"/>' },
  { key: 'external', label: 'Open',          svg: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>' },
  { key: 'plus',     label: 'More',          svg: '<path d="M5 12h14"/><path d="M12 5v14"/>' },
]
const ICON_BY_KEY = Object.fromEntries(GALLERY_ICONS.map(i => [i.key, i]))

// The band along the bottom: its background, its words' colour, and the
// button's colours (a round button that reads on the band).
export const GALLERY_OVERLAY_STYLES = {
  shade: { label: 'Shade',        bar: 'linear-gradient(rgba(0,0,0,0), rgba(0,0,0,0.78))', fg: '#fff', btnBg: '#fff', btnFg: '#111' },
  dark:  { label: 'Dark band',    bar: 'rgba(0,0,0,0.72)',          fg: '#fff', btnBg: '#fff',                btnFg: '#111' },
  light: { label: 'Light band',   bar: 'rgba(255,255,255,0.92)',    fg: '#111', btnBg: 'var(--c-primary)',    btnFg: 'var(--c-on-primary, #fff)' },
  brand: { label: 'Brand colour', bar: 'var(--c-primary)',          fg: 'var(--c-on-primary, #fff)', btnBg: 'var(--c-on-primary, #fff)', btnFg: 'var(--c-primary)' },
}
export const GALLERY_OVERLAY_SIZES = { sm: 'Small', md: 'Medium', lg: 'Large' }
const TEXT_PX = { sm: 13, md: 15, lg: 18 }

// A key looked up in a table must be its own entry, never one every object
// has ('constructor', 'valueOf').
const own = (table, key, fallback) => (Object.hasOwn(table, key) ? table[key] : fallback)
const words = v => String(v ?? '').replace(/\s+/g, ' ').trim()

/** The icon's key as drawn: a known one, else the arrow. */
export function galleryIconKey(key) {
  return own(ICON_BY_KEY, key, null) ? key : 'arrow'
}

/** What a screen reader says for an icon's button when no words are given. */
export function galleryIconLabel(key) {
  return ICON_BY_KEY[galleryIconKey(key)].label
}

/** The icon as an <svg> string (fixed markup from GALLERY_ICONS, never typed text). */
export function galleryIconSvg(key, px = 20) {
  const n = Math.max(8, Math.min(64, Number(px) || 20))
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + n + '" height="' + n + '" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
    + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
    + ICON_BY_KEY[galleryIconKey(key)].svg + '</svg>'
}

/** One picture's own settings as stored (what the editor edits), or the defaults. */
export function overlayFor(data, itemId) {
  const all = data?.overlays && typeof data.overlays === 'object' && !Array.isArray(data.overlays) ? data.overlays : {}
  const o = itemId != null && Object.hasOwn(all, itemId) && all[itemId] && typeof all[itemId] === 'object' ? all[itemId] : {}
  return { ...OVERLAY_DEFAULT, ...o }
}

/**
 * What to draw over one picture, or null for nothing:
 *   text   its own words, else (Show captions on) its alt text or file name
 *   href   where its button goes (siteLink(), rule 18), null for no button
 *   icon   the button's icon key
 *   label  what a screen reader says for the button: the button words
 *          given, else the icon's own ("Book a table")
 * A link that can't be drawn (javascript:, a //host link) means no button.
 */
export function galleryOverlay(data, item) {
  if (!item) return null
  const o = overlayFor(data, item.id)
  let text = words(o.text).slice(0, OVERLAY_TEXT_MAX)
  if (!text && data?.show_captions) text = words(item.alt_text || item.filename).slice(0, OVERLAY_TEXT_MAX)
  const href = words(o.link) ? siteLink(words(o.link)) : null
  if (!text && !href) return null
  const icon = galleryIconKey(o.icon)
  const label = words(o.label).slice(0, OVERLAY_LABEL_MAX) || galleryIconLabel(icon)
  return { text, href, icon, label }
}

/**
 * The band's look, as plain objects of CSS properties (kebab-case):
 * styleString() (shared/headingBlock.js) makes a style attribute of one,
 * styleObject() a React style prop.
 *   bar     the band along the picture's bottom (words left, button right;
 *           on a narrow picture the button goes under the words)
 *   text    the words
 *   button  the round icon button (44 px, a finger's width)
 */
export function galleryOverlayLook(data) {
  const s = own(GALLERY_OVERLAY_STYLES, data?.overlay_style, GALLERY_OVERLAY_STYLES.shade)
  const px = own(TEXT_PX, data?.overlay_size, TEXT_PX.md)
  return {
    bar: {
      position: 'absolute', left: '0', right: '0', bottom: '0',
      // On a narrow picture the words take the band's width and the button
      // goes under them, at the right, rather than squeezing the words.
      display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'flex-end', gap: '8px 10px',
      padding: (s === GALLERY_OVERLAY_STYLES.shade ? '28px' : '10px') + ' 12px 10px',
      background: s.bar, color: s.fg,
      'pointer-events': 'none',
    },
    text: {
      flex: '1 1 7em', 'min-width': '0',
      'font-size': px + 'px', 'line-height': '1.3', 'font-weight': '600',
      'overflow-wrap': 'anywhere', 'align-self': 'center',
    },
    button: {
      flex: '0 0 auto', width: '44px', height: '44px', 'margin-left': 'auto',
      display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center',
      'border-radius': '999px', background: s.btnBg, color: s.btnFg,
      'box-shadow': '0 2px 8px rgba(0,0,0,0.25)', 'pointer-events': 'auto',
      'text-decoration': 'none', 'touch-action': 'manipulation',
    },
  }
}

/**
 * The block's overlays with only the pictures that have something set, each
 * cleaned (words trimmed and cut, an unknown icon the arrow). The editor
 * saves through it, so a cleared picture leaves nothing behind.
 */
export function cleanOverlays(overlays) {
  const out = {}
  if (!overlays || typeof overlays !== 'object' || Array.isArray(overlays)) return out
  for (const [id, o] of Object.entries(overlays)) {
    if (!o || typeof o !== 'object') continue
    const text = String(o.text ?? '').slice(0, OVERLAY_TEXT_MAX)
    const link = String(o.link ?? '').trim()
    const label = String(o.label ?? '').slice(0, OVERLAY_LABEL_MAX)
    const icon = galleryIconKey(o.icon)
    // An icon picked before the link is kept, so it waits for the link.
    if (!text.trim() && !link && !label.trim() && icon === OVERLAY_DEFAULT.icon) continue
    out[id] = { text, link, icon, label }
  }
  return out
}

// The widths at or under which a grid or masonry gallery shows two columns,
// then one (gallery.eta's media queries; the builder's canvas by its own
// width, so the preview beside the settings shows what the site shows there).
export const GALLERY_BREAKS = { two: 800, one: 500 }

/** The columns a grid or masonry gallery shows at a width (px); 0 = unknown, as set. */
export function galleryColumnsAt(columns, width) {
  const cols = Math.max(2, Math.min(4, Number(columns) || 3))
  if (!(width > 0)) return cols
  if (width <= GALLERY_BREAKS.one) return 1
  if (width <= GALLERY_BREAKS.two) return Math.min(2, cols)
  return cols
}

/** The links a gallery's buttons go to, for the pictures it shows (the
 * publish check reads these instead of every picture's, so a picture that
 * left the gallery can't fail the check). */
export function galleryLinks(data, items) {
  const out = []
  for (const it of Array.isArray(items) ? items : []) {
    const link = words(overlayFor(data, it?.id).link)
    if (link) out.push(link)
  }
  return out
}
