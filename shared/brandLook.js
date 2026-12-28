// shared/brandLook.js
//
// The group's brand as Brand & theme and Website, Look and layout hold it
// (tenant_site.theme and its older single columns; a venue with a look of its
// own: website_config). The one implementation for the admin's pages and for
// Pepper's brand tools (api/src/ai/tools/brand.js, 28 Dec 2026):
//
//   BRAND_COLOURS, colourName(), colourProblems()   the seven colours in words,
//                      and which of them can't be read well
//   STANDARD_LOOK, fullTheme()   the look with nothing set, and a saved theme
//                      with every value (what the page's boxes show)
//   READY_LOOKS        the ready-made looks (Start from an idea)
//   SPACE_WORDS, DEFAULT_BOXED_STEPS ...   the five spaces at a page's sides
//   lookColumns()      what saving a theme writes, the older columns too
//   ownLookCopy()      what giving a venue its own look writes
//   lookLines()        every setting of a look in words
//   changeTheme()      a theme with some of it changed, and what changed in words
//
// Plain ESM, relative imports only: api/test and shared/test read it.

import { ACCENT_FONT_DEFAULT } from './fonts.js'
import { contrast, isHexColour, cleanHex, cornersOf, websiteCorners } from './themeKit.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

// ── Colours in words ────────────────────────────────────────────

/** The brand's seven colours, in the order they are picked. */
export const BRAND_COLOURS = [
  { key: 'primary',    label: 'Main colour', hint: 'Buttons, headings and links.' },
  { key: 'accent',     label: 'Accent',      hint: 'Beside the main colour, for touches that stand out.' },
  { key: 'background', label: 'Page',        hint: 'Behind everything.' },
  { key: 'surface',    label: 'Cards',       hint: 'Boxes and bands that lie on the page.' },
  { key: 'text',       label: 'Text',        hint: 'Most words.' },
  { key: 'muted',      label: 'Quiet text',  hint: 'Smaller words: dates, notes.' },
  { key: 'border',     label: 'Lines',       hint: 'Thin lines round boxes.' },
]
const NAMES = Object.fromEntries(BRAND_COLOURS.map(c => [c.key, c.label]))
const LABELS = new Set(BRAND_COLOURS.map(c => c.label))

/** The colour a card's line names ("Main colour: #630812"), to draw beside it, or null. */
export function lineColour(line) {
  const [, label, code] = /^(.+): (#[0-9a-f]{6})$/i.exec(String(line ?? '')) || []
  return LABELS.has(label) ? code : null
}

/** A brand colour's name by its key ('primary': 'Main colour'), or the key. */
export const colourName = key => NAMES[key] || key

// The theme maker's own limits (normaliseKit(), shared/themeKit.js).
const low = (a, b, min) => isHexColour(a) && isHexColour(b) && contrast(a, b) < min

/**
 * What can't be read well, by the colour to change: { text: 'Hard to read on
 * the page colour.' }. Nothing in it: all of it reads.
 */
export function colourProblems(c = {}) {
  const out = {}
  const on = (key, min) => {
    const where = [low(c[key], c.background, min) && 'the page', low(c[key], c.surface, min) && 'cards'].filter(Boolean)
    if (where.length) out[key] = 'Hard to read on ' + list(where) + '.'
  }
  on('text', 4.5)
  on('muted', 3)
  if (low('#ffffff', c.primary, 4.5)) out.primary = 'The white words on buttons are hard to read on it. A darker one is better.'
  else if (low(c.primary, c.background, 3)) out.primary = 'Hard to see on the page colour.'
  return out
}

// ── The spaces at a page's sides ────────────────────────────────

/** The spaces' names, by step: 0 none, 1 to 5 the group's own sizes. */
export const SPACE_WORDS = ['None', 'Very small', 'Small', 'Medium', 'Large', 'Very large']
export const DEFAULT_BOXED_STEP = 2
export const DEFAULT_CONTAINER_MAX_PX = 1100
// The five sizes with nothing set: head.eta keeps the same five.
export const DEFAULT_BOXED_STEPS = [
  { value: 16, unit: 'px' },
  { value: 24, unit: 'px' },
  { value: 40, unit: 'px' },
  { value: 64, unit: 'px' },
  { value: 96, unit: 'px' },
]
/** The five sizes a theme uses: its own when it has all five, else the usual ones. */
export const boxedSteps = spacing =>
  (Array.isArray(spacing?.boxed_steps) && spacing.boxed_steps.length === DEFAULT_BOXED_STEPS.length ? spacing.boxed_steps : DEFAULT_BOXED_STEPS)

// ── The look ────────────────────────────────────────────────────

/** The look with nothing set: Start again from the standard look. */
export const STANDARD_LOOK = {
  colors: {
    primary: '#630812', accent: '#f4a7b9', background: '#ffffff',
    surface: '#f9f6f1', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb',
  },
  typography: {
    heading_font: 'Inter', body_font: 'Inter', script_font: ACCENT_FONT_DEFAULT,
    base_size_px: 16, heading_scale: 1.25, heading_weight: 700,
    body_weight: 400, line_height: 1.5, letter_spacing: 'normal',
  },
  spacing: { container_max_px: DEFAULT_CONTAINER_MAX_PX, section_y_px: 72, section_y_mobile_px: 48, gap_px: 24 },
  radii:   { sm_px: 4, md_px: 8, lg_px: 16 },
  logo:    { height_px: 36, show_name_beside: true },
  buttons: { radius_px: 4, padding_y_px: 12, padding_x_px: 28, weight: 600 },
  hero:    { overlay_opacity: 0.4, min_height_px: 520 },
}

/** A saved theme with every value: what isn't set comes from the standard look. */
export function fullTheme(existing) {
  const out = {}
  for (const k of Object.keys(STANDARD_LOOK)) out[k] = { ...STANDARD_LOOK[k], ...(existing?.[k] || {}) }
  return out
}

/** The ready-made looks: colours and two fonts each, filled into the form when one is tapped. */
export const READY_LOOKS = [
  {
    key: 'classic-burgundy',
    label: 'Classic burgundy',
    description: 'Warm and traditional.',
    theme: {
      colors:     { primary: '#630812', accent: '#f4a7b9', background: '#ffffff', surface: '#f9f6f1', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb' },
      typography: { heading_font: 'Playfair Display', body_font: 'Inter' },
    },
  },
  {
    key: 'modern-mono',
    label: 'Modern mono',
    description: 'Black on white, with big headings.',
    theme: {
      colors:     { primary: '#0a0a0a', accent: '#2563eb', background: '#ffffff', surface: '#f5f5f5', text: '#0a0a0a', muted: '#525252', border: '#e5e5e5' },
      typography: { heading_font: 'DM Serif Display', body_font: 'Inter' },
    },
  },
  {
    key: 'warm-terracotta',
    label: 'Warm terracotta',
    description: 'Sunny and relaxed.',
    theme: {
      colors:     { primary: '#b85c38', accent: '#e8a87c', background: '#fefaf6', surface: '#f5e6d3', text: '#2d1810', muted: '#7a5a4a', border: '#e8d5b7' },
      typography: { heading_font: 'Cormorant Garamond', body_font: 'Karla' },
    },
  },
  {
    key: 'fresh-greens',
    label: 'Fresh greens',
    description: 'Light and fresh, like a market.',
    theme: {
      colors:     { primary: '#2d5a3d', accent: '#88b366', background: '#ffffff', surface: '#f4f9f4', text: '#1a2e22', muted: '#5e7568', border: '#dde8de' },
      typography: { heading_font: 'Lora', body_font: 'Open Sans' },
    },
  },
  {
    key: 'midnight-bistro',
    label: 'Midnight bistro',
    description: 'Dark and moody, for evenings.',
    theme: {
      colors:     { primary: '#d4af37', accent: '#e8c258', background: '#1a1a1a', surface: '#2a2a2a', text: '#f5f5f5', muted: '#a0a0a0', border: '#3a3a3a' },
      typography: { heading_font: 'Playfair Display', body_font: 'Manrope' },
    },
  },
  {
    key: 'coastal-blue',
    label: 'Coastal blue',
    description: 'Crisp and airy, by the sea.',
    theme: {
      colors:     { primary: '#1e6091', accent: '#7fc1de', background: '#fbfdff', surface: '#eef6fb', text: '#0d2940', muted: '#5a7a92', border: '#d4e3ed' },
      typography: { heading_font: 'Libre Baskerville', body_font: 'Work Sans' },
    },
  },
]

// ── Saving ──────────────────────────────────────────────────────

/** A saved theme's own parts, without anything it has no place for (the route refuses those). */
export const themeParts = theme =>
  Object.fromEntries(Object.keys(STANDARD_LOOK).filter(k => theme?.[k]).map(k => [k, theme[k]]))

/**
 * What saving a theme writes: the theme, and the older single colour and font
 * columns, which follow it (emails, the guest booking page and printed menus
 * still read them). A colour or font the theme doesn't name leaves its column.
 */
export function lookColumns(theme) {
  return {
    theme,
    ...(theme.colors?.primary ? { primary_colour: theme.colors.primary } : {}),
    ...(theme.typography?.body_font ? { font_family: theme.typography.body_font } : {}),
  }
}

/**
 * What giving a venue a look of its own writes on its website_config: a copy of
 * the group's brand, its own from then on (BRAND_OVERRIDE_FIELDS,
 * shared/siteConfig.js). Its name is not copied: left empty, its pages use the
 * Brand name through the names rule (shared/businessNames.js).
 */
export const ownLookCopy = site => ({
  use_brand_override: true,
  tagline:          site.tagline ?? null,
  logo_url:         site.logo_url ?? null,
  favicon_url:      site.favicon_url ?? null,
  primary_colour:   site.primary_colour || STANDARD_LOOK.colors.primary,
  secondary_colour: site.secondary_colour ?? null,
  font_family:      site.font_family || STANDARD_LOOK.typography.body_font,
  template_key:     site.template_key || 'classic',
  og_image_url:     site.og_image_url ?? null,
  theme:            themeParts(site.theme),
})

// ── A change to the look, in words ──────────────────────────────

const px = v => v + ' px'
const stepSize = s => s.value + (s.unit === '%' ? '%' : ' px')
const stepLine = s => stepSize(s) + (s.mobile_value != null ? ' (' + stepSize({ value: s.mobile_value, unit: s.mobile_unit || s.unit }) + ' on a phone)' : '')
/** The size of headings in words, as the page's slider says it. */
export const headingSizeWords = scale => (scale < 1.15 ? 'Close to the text' : scale < 1.4 ? 'Standard' : 'Large')
const CORNER_WORDS = { square: 'Square', soft: 'Soft', round: 'Round' }

/**
 * Every setting of the look in words, in the order the pages have them:
 * [{ key, label, value }]. `theme` is a saved theme (fullTheme() fills it).
 */
export function lookLines(theme) {
  const t = fullTheme(theme)
  const steps = boxedSteps(t.spacing)
  const word = (n, phone) => {
    const s = steps[n - 1]
    return SPACE_WORDS[n] + ', ' + stepSize(phone && s.mobile_value != null ? { value: s.mobile_value, unit: s.mobile_unit || s.unit } : s)
  }
  const phone = t.spacing.boxed_step_mobile ?? null
  return [
    ...BRAND_COLOURS.map(c => ({ key: 'colors.' + c.key, label: c.label, value: cleanHex(t.colors[c.key], t.colors[c.key]) })),
    { key: 'colors.background_image', label: 'Picture behind the page', value: t.colors.background_image ? 'Yes' : 'None' },
    { key: 'typography.heading_font', label: 'Font for headings', value: t.typography.heading_font },
    { key: 'typography.body_font', label: 'Font for text', value: t.typography.body_font },
    { key: 'typography.script_font', label: 'Accent font', value: t.typography.script_font },
    { key: 'typography.base_size_px', label: 'Size of the text', value: px(t.typography.base_size_px) },
    { key: 'typography.heading_scale', label: 'Size of headings', value: headingSizeWords(t.typography.heading_scale) + ' (' + t.typography.heading_scale + ')' },
    { key: 'corners', label: 'Corners', value: CORNER_WORDS[cornersOf(t)] },
    { key: 'spacing.container_max_px', label: 'Widest a page gets', value: px(t.spacing.container_max_px) },
    { key: 'spacing.boxed_step', label: 'Space at the sides', value: word(Number(t.spacing.boxed_step ?? DEFAULT_BOXED_STEP), false) },
    { key: 'spacing.boxed_step_mobile', label: 'Space at the sides on a phone', value: phone ? word(Number(phone), true) : 'The same size' },
    { key: 'spacing.section_y_px', label: 'Space above and below each section', value: px(t.spacing.section_y_px) },
    { key: 'spacing.section_y_mobile_px', label: 'The same on a phone', value: px(t.spacing.section_y_mobile_px) },
    ...steps.map((s, i) => ({ key: 'spacing.boxed_steps.' + (i + 1), label: 'The size called ' + SPACE_WORDS[i + 1], value: stepLine(s) })),
  ]
}

/**
 * A saved theme with some of it changed, everything else as it was saved
 * (saving a theme replaces the whole of it): { theme, changes: [{ key, label,
 * before, after }] }. `want`:
 *   from        'standard' or a READY_LOOKS key: its colours and fonts first
 *               (the standard look sets the sizes and corners too), then the rest
 *   colors, typography, spacing   values by the theme's own keys
 *   corners     'square' | 'soft' | 'round' (cards and buttons)
 *   steps       { 1..5: { value, unit, mobile_value, mobile_unit } }, what the five sizes are
 */
export function changeTheme(saved, want = {}) {
  const was = themeParts(saved)
  const start = want.from === 'standard'
    ? { colors: { ...STANDARD_LOOK.colors, background_image: null }, typography: STANDARD_LOOK.typography, radii: STANDARD_LOOK.radii, buttons: STANDARD_LOOK.buttons }
    : READY_LOOKS.find(l => l.key === want.from)?.theme || {}
  const parts = [start, want.corners ? websiteCorners(want.corners) : {}, { colors: want.colors, typography: want.typography, spacing: want.spacing }]
  const theme = { ...was }
  for (const p of parts) {
    for (const [k, v] of Object.entries(p)) if (v && Object.keys(v).length) theme[k] = { ...theme[k], ...v }
  }
  if (want.steps && Object.keys(want.steps).length) {
    theme.spacing = { ...theme.spacing, boxed_steps: boxedSteps(theme.spacing).map((s, i) => want.steps[i + 1] || s) }
  }
  const before = lookLines(was)
  const changes = lookLines(theme).flatMap((l, i) => {
    const old = before[i].value
    const picture = l.key === 'colors.background_image' && (theme.colors?.background_image || null) !== (was.colors?.background_image || null)
    if (l.value === old && !picture) return []
    return [{ key: l.key, label: l.label, before: old, after: l.value === old ? 'Another picture' : l.value }]
  })
  return { theme, changes }
}
