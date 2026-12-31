// shared/colour.js
//
// Colour maths, in one place: reading and mixing #rrggbb colours, how well two
// of them read on each other (WCAG contrast) and the words' colour on a colour
// a restaurant chose:
//
//   inkOn(bg)                near-black or white, whichever reads better
//   readableOn(fg, bg, min)  fg moved lighter or darker until it reads
//
// Taken out of themeKit.js (31 Dec 2026), which hands all of it on, so that a
// file the browser loads by its own address can use it: loyalty.js (GET
// /order-api/colour.js) and voucherLayout.js (voucherApi.js SHOP_FILES).
// Plain ESM, no imports.

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

export function isHexColour(v) { return typeof v === 'string' && HEX.test(v.trim()) }

/** '#abc' / '#aabbcc' -> [r, g, b] (0-255), or null. */
export function rgbOf(hex) {
  if (!isHexColour(hex)) return null
  let h = hex.trim().slice(1)
  if (h.length === 3) h = h.split('').map(c => c + c).join('')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

export function hexOf(rgb) {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
}

/** Lower-case #rrggbb, or the fallback. */
export function cleanHex(v, fallback = null) {
  const rgb = rgbOf(v)
  return rgb ? hexOf(rgb) : fallback
}

/** WCAG relative luminance (0 black - 1 white). */
export function luminance(hex) {
  const rgb = rgbOf(hex) || [0, 0, 0]
  const c = rgb.map(v => {
    const x = v / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}

/** WCAG contrast ratio of two colours (1 - 21). */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** a with t (0-1) of b mixed in. */
export function mix(a, b, t) {
  const x = rgbOf(a) || [0, 0, 0], y = rgbOf(b) || [0, 0, 0]
  return hexOf(x.map((v, i) => v + (y[i] - v) * t))
}

/** Near-black or white, whichever reads better on bg. */
export function inkOn(bg) {
  return contrast('#111111', bg) >= contrast('#ffffff', bg) ? '#111111' : '#ffffff'
}

/** [h 0-360, s 0-1, l 0-1] */
export function hslOf(hex) {
  const [r, g, b] = (rgbOf(hex) || [0, 0, 0]).map(v => v / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return [h * 60, s, l]
}

export function hexFromHsl(h, s, l) {
  const hue = ((h % 360) + 360) % 360 / 360
  const sat = Math.max(0, Math.min(1, s)), lig = Math.max(0, Math.min(1, l))
  if (sat === 0) return hexOf([lig * 255, lig * 255, lig * 255])
  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat
  const p = 2 * lig - q
  const f = t => {
    let x = t
    if (x < 0) x += 1
    if (x > 1) x -= 1
    if (x < 1 / 6) return p + (q - p) * 6 * x
    if (x < 1 / 2) return q
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6
    return p
  }
  return hexOf([f(hue + 1 / 3) * 255, f(hue) * 255, f(hue - 1 / 3) * 255])
}

/** The same colour lighter or darker (keeps its hue). */
export function withLightness(hex, l) {
  const [h, s] = hslOf(hex)
  return hexFromHsl(h, s, l)
}

/**
 * fg moved lighter or darker, keeping its hue, until it reaches `min` to 1
 * against bg; near-black or white when no shade of it does.
 */
export function readableOn(fg, bg, min = 4.5) {
  const col = cleanHex(fg, '#111111')
  if (contrast(col, bg) >= min) return col
  const [h, s, l] = hslOf(col)
  const darker = luminance(bg) > 0.18
  for (let i = 1; i <= 50; i++) {
    const next = hexFromHsl(h, s, darker ? l - i * 0.02 : l + i * 0.02)
    if (contrast(next, bg) >= min) return next
  }
  const ink = inkOn(bg)
  return contrast(ink, bg) >= min ? ink : (darker ? '#000000' : '#ffffff')
}
