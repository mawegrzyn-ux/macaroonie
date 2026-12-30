// A neon sign from a picture (docs/RESTAURANT_SCENE.md 28): what of a photo or a
// logo is tubes, on nothing, for the store designer to hang and light
// (three/signs.js). It all happens in the browser: Media gets only what comes out. Pure.
//
//   neonFrom({ data, width, height }, { keep, tubes }) -> { data, width, height, sort } or null
//     data    RGBA, as a canvas gives it; see-through where the picture is
//     keep    how much of the glow round the tubes stays, 0 (the tubes alone) to 1
//     tubes   'filled' as the picture has it, or 'outline': a tube along its edges
//     sort    what the picture was: 'lit' (a sign that is on, on something dark), 'flat' (a drawing
//             or a logo), and with that `lines`: whether it is drawn in lines already

import { LOGO, isPicture } from './stuffs.js'

export const NEON_KIND = 'neonPicture'
export const NEON_SIZES = [100, 8000] // millimetres across
const DEEP = 50

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
const smooth = (v, a, b) => { const t = clamp((v - a) / Math.max(1e-6, b - a)); return t * t * (3 - 2 * t) }
/** The value a share of a list is under. */
function under(list, share) { const s = Float32Array.from(list).sort(); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * share))] : 0 }

/** What the picture is on: null where it is on nothing, else the usual colour along its edge. */
function groundOf({ data, width: w, height: h }) {
  const edge = []
  const deep = Math.max(1, Math.round(Math.min(w, h) * 0.02))
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (x < deep || y < deep || x >= w - deep || y >= h - deep) edge.push((y * w + x) * 4)
  if (edge.filter(i => data[i + 3] < 128).length > edge.length * 0.5) return null
  return [0, 1, 2].map(k => under(edge.map(i => data[i + k]), 0.5))
}

/** How far each point inside is from the outside, in points. */
function depths(inside, w, h) {
  const d = new Float32Array(w * h)
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x])
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) d[y * w + x] = inside[y * w + x] ? Math.min(at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414) : 0
  for (let y = h - 1; y >= 0; y -= 1) for (let x = w - 1; x >= 0; x -= 1) if (inside[y * w + x]) d[y * w + x] = Math.min(d[y * w + x], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414)
  return d
}

/** Specks too small to be a tube, taken out. */
function sweep(alpha, w, h) {
  const least = Math.max(6, w * h * 0.00012)
  const seen = new Uint8Array(w * h)
  for (let i = 0; i < alpha.length; i += 1) {
    if (seen[i] || alpha[i] < 0.1) continue
    const piece = [i]
    seen[i] = 1
    let most = 0
    for (let k = 0; k < piece.length; k += 1) {
      const p = piece[k]
      most = Math.max(most, alpha[p])
      const x = p % w
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < alpha.length && !seen[q] && alpha[q] >= 0.1) { seen[q] = 1; piece.push(q) }
    }
    if (piece.length < least || most < 0.35) for (const p of piece) alpha[p] = 0
  }
}

/**
 * The colour of the light round each point: [r, g, b] each 0 to 255, null where there is none. A tube that is
 * on is white in its middle in a photo; what colour it is, is in its glow.
 */
function lightRound({ data, width: w, height: h }, far, reach) {
  const W = w + 1
  const sums = [0, 1, 2, 3].map(() => new Float64Array(W * (h + 1)))
  for (let y = 0; y < h; y += 1) {
    const row = [0, 0, 0, 0]
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4
      const [top, low] = [Math.max(data[i], data[i + 1], data[i + 2], 1), Math.min(data[i], data[i + 1], data[i + 2])]
      const says = far[y * w + x] * (1 - low / top) ** 2
      for (let k = 0; k < 4; k += 1) { row[k] += says * (k < 3 ? data[i + k] * 255 / top : 1); sums[k][(y + 1) * W + x + 1] = sums[k][y * W + x + 1] + row[k] }
    }
  }
  return i => {
    const [x, y] = [i % w, Math.floor(i / w)]
    const [x1, x2, y1, y2] = [Math.max(0, x - reach), Math.min(w, x + reach + 1), Math.max(0, y - reach), Math.min(h, y + reach + 1)]
    const [r, g, b, all] = sums.map(s => s[y2 * W + x2] - s[y1 * W + x2] - s[y2 * W + x1] + s[y1 * W + x1])
    return all > (x2 - x1) * (y2 - y1) * 0.004 ? [r / all, g / all, b / all] : null
  }
}

export function neonFrom(picture, { keep = 0, tubes = null } = {}) {
  const { data, width: w, height: h } = picture
  const n = w * h
  const ground = groundOf(picture)
  const lit = !!ground && Math.max(...ground) < 110
  const alpha = new Float32Array(n)
  let glow = null
  if (!ground) for (let i = 0; i < n; i += 1) alpha[i] = data[i * 4 + 3] / 255
  else {
    // How much brighter than what is behind it, or on something light how different.
    const back = Math.max(...ground)
    const far = new Float32Array(n)
    for (let i = 0; i < n; i += 1) {
      const p = [0, 1, 2].map(k => data[i * 4 + k])
      far[i] = (lit ? Math.max(0, Math.max(...p) - back) : Math.max(...p.map((v, k) => Math.abs(v - ground[k])))) / 255 * (data[i * 4 + 3] / 255)
    }
    if (lit) glow = lightRound(picture, far, Math.max(4, Math.round(Math.max(w, h) * 0.014)))
    const peak = under(far.filter(v => v > 0.12), 0.9)
    if (!peak) return null
    const from = lit ? peak * (0.12 + 0.55 * (1 - clamp(keep))) : peak * 0.2
    const to = lit ? Math.min(peak, from + peak * (0.12 + 0.5 * clamp(keep))) : peak * 0.6
    for (let i = 0; i < n; i += 1) alpha[i] = smooth(far[i], from, to)
  }
  sweep(alpha, w, h)
  const count = alpha.reduce((m, a) => m + (a > 0.5 ? 1 : 0), 0)
  if (count < n * 0.0004 || count > n * 0.9) return null

  const out = new Uint8ClampedArray(n * 4)
  const tube = Math.max(3, Math.max(w, h) * 0.011) // how thick a tube is, where the picture doesn't say
  const inside = Uint8Array.from(alpha, a => (a > 0.5 ? 1 : 0))
  const deep = lit ? null : depths(inside, w, h)
  const lines = !lit && under(deep.filter(v => v > 0), 0.9) < tube * 1.1
  const outline = !lit && (tubes ?? (lines ? 'filled' : 'outline')) === 'outline'
  for (let i = 0; i < n; i += 1) {
    let a = alpha[i]
    let hot = 0 // how white the tube is there: its middle
    if (outline) { const t = clamp(1 - Math.abs(deep[i] - tube * 0.55) / (tube * 0.55)); a = inside[i] ? smooth(t, 0, 0.55) : 0; hot = smooth(t, 0.45, 1) * 0.7 }
    else if (!lit && lines) hot = smooth(deep[i] / tube, 0.12, 0.6) * 0.6
    if (a <= 0) continue
    let rgb = [0, 1, 2].map(k => data[i * 4 + k])
    if (lit) rgb = rgb.map((v, k) => v - ground[k] * (1 - a)) // less what shone through from behind
    const [top, low] = [Math.max(1, ...rgb), Math.max(0, Math.min(...rgb))]
    // Light has no dark colours: black and grey ink is a white tube, the rest as bright as it goes.
    rgb = !lit && top < 90 && top - low < 40 ? [255, 244, 232] : rgb.map(v => Math.max(0, v) * 255 / top)
    if (lit && low > top * 0.5) { const of = glow(i); if (of) rgb = rgb.map((v, k) => v + (of[k] - v) * 0.4 * smooth(low / top, 0.5, 0.8)) }
    for (let k = 0; k < 3; k += 1) out[i * 4 + k] = rgb[k] + (255 - rgb[k]) * hot
    out[i * 4 + 3] = a * 255
  }
  // No more of it than the tubes take.
  let [x1, y1, x2, y2] = [w, h, -1, -1]
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (out[(y * w + x) * 4 + 3] > 24) { x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y) }
  if (x2 < 0) return null
  ;[x1, y1, x2, y2] = [Math.max(0, x1 - 2), Math.max(0, y1 - 2), Math.min(w - 1, x2 + 2), Math.min(h - 1, y2 + 2)]
  const [cw, ch] = [x2 - x1 + 1, y2 - y1 + 1]
  if (cw < 12 || ch < 6) return null
  const cut = new Uint8ClampedArray(cw * ch * 4)
  for (let y = 0; y < ch; y += 1) cut.set(out.subarray(((y + y1) * w + x1) * 4, ((y + y1) * w + x1 + cw) * 4), y * cw * 4)
  return { data: cut, width: cw, height: ch, sort: lit ? 'lit' : 'flat', lines }
}

/** The options of one on a plan or the group's list: a picture of its own, and whether it is off. */
export const isNeon = o => !!o && isPicture(o.image) && o.image !== LOGO && (o.off === undefined || o.off === true)
/** One as the list has the others: `wide` millimetres across, `shape` its picture's width by its height. */
export function neonThing(name, image, wide, shape) {
  const high = Math.max(20, Math.round(wide / shape))
  const from = Math.max(0, Math.round(1900 - high / 2))
  return { key: 'own', kind: NEON_KIND, name, size: [Math.round(wide), DEEP], z: [from, from + high], on: 'wall', solid: false, options: { image } }
}
/** What thingOf() says of one. */
export const neonOf = () => ({ key: 'own', kind: NEON_KIND, name: 'Neon sign', on: 'wall', solid: false, size: [1000, DEEP], z: [1650, 2150], parts: { all: ['Colour'] } })
