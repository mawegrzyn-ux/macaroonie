// The office's colours (docs/OFFICE_UI.md, sections 6 and 9). A group sets
// two colours: its theme colour (Settings) and its website's accent. Every
// colour the office draws from them is worked out here, so any pair works:
// words on a fill are white or ink, whichever reads better on it, and a
// colour used for words is darkened until it reads on white. No React and no
// DOM: SettingsContext.jsx writes what this gives onto the page, and
// api/test/core-office-colours.test.mjs tests it.

export const INK = '#1b2026'
const WHITE = '#ffffff'
const BLACK = '#000000'
// The ground's own grey, before the group's colour is mixed in.
const GROUND = '#f1f2f4'
// What WCAG AA asks of words, 4.5 to 1, and of a control's edge, 3 to 1.
export const READS_AT = 4.5
export const SEEN_AT = 3

export const isHex = v => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const toHex = parts => '#' + parts
  .map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0'))
  .join('')

function luminance(hex) {
  const [r, g, b] = rgb(hex).map(v => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast between two colours, 1 to 21. */
export function contrast(a, b) {
  const la = luminance(a), lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** The colour `t` of the way from a to b (0 is a, 1 is b). */
export function mix(a, b, t) {
  const A = rgb(a), B = rgb(b)
  return toHex(A.map((v, i) => v + (B[i] - v) * t))
}

/** White or ink for words on this fill, whichever reads better; black on the mid tones where neither does. */
export function inkOn(fill) {
  const best = contrast(WHITE, fill) >= contrast(INK, fill) ? WHITE : INK
  return contrast(best, fill) >= READS_AT ? best : contrast(WHITE, fill) >= contrast(BLACK, fill) ? WHITE : BLACK
}

/** The colour darkened until words in it read on `on`. */
export function textSafe(hex, on = WHITE, target = READS_AT) {
  let out = hex
  for (let t = 0; contrast(out, on) < target && t < 1; t += 0.04) out = mix(hex, '#000000', t + 0.04)
  return out
}

/**
 * "H S% L%", the form the colour variables in index.css are kept in, to one
 * decimal: whole numbers moved a colour enough to take it under READS_AT.
 */
export function hexToHsl(hex) {
  if (!isHex(hex)) return null
  const [r, g, b] = rgb(hex).map(v => v / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const delta = max - min
  const l = (max + min) / 2
  let h = 0, s = 0
  if (delta > 0) {
    s = delta / (1 - Math.abs(2 * l - 1))
    if (max === r) h = ((g - b) / delta) % 6
    else if (max === g) h = (b - r) / delta + 2
    else h = (r - g) / delta + 4
    h *= 60
    if (h < 0) h += 360
  }
  const one = v => Math.round(v * 10) / 10
  return `${one(h)} ${one(s * 100)}% ${one(l * 100)}%`
}

// The dark rail, for a group that picks it (docs/OFFICE_UI.md 5.1).
const DARK_RAIL = '#20242a'
// Under this contrast two fills can't be told apart at a glance.
const APART = 1.9

/**
 * The rail's colours: the group's own, or the dark one. The key you are on is
 * the website's accent on the group's colour, and the group's colour on the
 * dark rail; when the two are too close to tell apart, a tint of the rail.
 *   rail, onRail, quiet   the rail, its words, its keys at rest
 *   hover, on, onOn       a key under a finger, the key you are on and its words
 */
export function railColours(theme, accent, kind = 'colour') {
  const { fill } = officeColours(theme)
  const rail = kind === 'dark' ? DARK_RAIL : fill
  const onRail = inkOn(rail)
  const mark = kind === 'dark' ? fill : accent
  const on = isHex(mark) && contrast(mark, rail) >= APART ? mark : mix(rail, onRail, 0.24)
  // At rest a key's words still read on the rail: most of the way to full strength.
  let quiet = mix(rail, onRail, 0.78)
  for (let t = 0.82; contrast(quiet, rail) < READS_AT && t <= 1; t += 0.06) quiet = mix(rail, onRail, Math.min(1, t))
  return { rail, onRail, quiet, hover: mix(rail, onRail, 0.14), on, onOn: inkOn(on) }
}

/**
 * What the office draws from a group's theme colour, as #rrggbb:
 *   fill, onFill   the one filled button and the words on it
 *   ink            the theme colour as words, and the focus ring
 *   edge           the line round the fill: the fill itself, or the ink when the
 *                  fill is so light it is lost on the page (pale)
 *   ground         behind the page: a light grey with a little of the theme in it
 *   tile           behind things that belong together: the ground, lighter
 *   line           lines inside a tile
 */
export function officeColours(theme) {
  const fill = isHex(theme) ? theme : '#630812'
  const dark = textSafe(fill)
  const ground = mix(GROUND, dark, 0.05)
  const ink = textSafe(dark, ground)      // reads on the ground, so on a tile and on white too
  const tile = mix(ground, WHITE, 0.38)
  const pale = contrast(fill, tile) < SEEN_AT
  return {
    fill,
    onFill: inkOn(fill),
    ink,
    edge: pale ? ink : fill,
    pale,
    ground,
    tile,
    line: mix(ground, ink, 0.07),
  }
}
