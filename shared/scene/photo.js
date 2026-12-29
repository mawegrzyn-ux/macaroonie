// A photo of a wall or a floor made into a piece that repeats
// (docs/RESTAURANT_SCENE.md 20): laid flat from the four corners somebody marked,
// its light evened, its edges made to meet. A picture here is
// { width, height, data }, four numbers a point as a canvas gives them.
//
// Corners go round from the top left: [[x, y], top right, bottom right, bottom left],
// in the photo's own points. Pure arithmetic; the page has the canvases.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const minus = (a, b) => [a[0] - b[0], a[1] - b[1]]
const long = a => Math.hypot(...a)

/** Four corners that lie as those of a window seen from somewhere: no side over another, none too near the next. */
export function isPiece(corners, least = 8) {
  const turn = corners.map((p, i) => { const [a, b] = [minus(corners[(i + 1) % 4], p), minus(corners[(i + 2) % 4], corners[(i + 1) % 4])]; return a[0] * b[1] - a[1] * b[0] })
  return turn.every(t => t > 0) && corners.every((p, i) => long(minus(corners[(i + 1) % 4], p)) >= least)
}

const USUAL = 0.85 // how far a phone's lens is from its picture, in the picture's long sides
/**
 * How many times as wide as it is high the piece really is, though it was seen at a
 * slant: what its sides run to tells how the camera stood. `size`: the photo's [width, height].
 */
export function shapeOf(corners, [w, h]) {
  const [tl, tr, br, bl] = corners.map(([x, y]) => [x - w / 2, y - h / 2, 1])
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const over = cross(tl, br)
  const [across, down] = [dot(over, bl) / dot(cross(tr, br), bl), dot(over, tr) / dot(cross(bl, br), tr)]
  const [a, b] = [tr.map((v, i) => v * across - tl[i]), bl.map((v, i) => v * down - tl[i])]
  const side = Math.max(w, h)
  // Both ways run together somewhere: the lens can be worked out. Else it is an ordinary one.
  const f2 = -(a[0] * b[0] + a[1] * b[1]) / (a[2] * b[2])
  const f = Number.isFinite(f2) && f2 > 0 && Math.sqrt(f2) > side * 0.4 && Math.sqrt(f2) < side * 4 ? Math.sqrt(f2) : side * USUAL
  const size = v => Math.hypot(v[0] / f, v[1] / f, v[2])
  const shape = size(a) / size(b)
  return Number.isFinite(shape) && shape > 0 ? clamp(shape, 0.02, 50) : 1
}

/** Where a spot of the piece ([0 to 1 along, 0 to 1 down]) is in the photo. */
export function placeIn(corners) {
  const [p0, p1, p2, p3] = corners
  const [d1, d2] = [minus(p1, p2), minus(p3, p2)]
  const s = [p0[0] - p1[0] + p2[0] - p3[0], p0[1] - p1[1] + p2[1] - p3[1]]
  const under = d1[0] * d2[1] - d2[0] * d1[1]
  const [g, h] = [(s[0] * d2[1] - d2[0] * s[1]) / under, (d1[0] * s[1] - s[0] * d1[1]) / under]
  const m = [0, 1].map(k => [p1[k] - p0[k] + g * p1[k], p3[k] - p0[k] + h * p3[k], p0[k]])
  return (u, v) => { const w = g * u + h * v + 1; return [(m[0][0] * u + m[0][1] * v + m[0][2]) / w, (m[1][0] * u + m[1][1] * v + m[1][2]) / w] }
}

/** The piece laid flat, `width` by `height` points. */
export function flatten(photo, corners, width, height) {
  const at = placeIn(corners)
  const out = new Uint8ClampedArray(width * height * 4)
  // As many looks a point as it takes to miss none of the photo's own.
  const n = clamp(Math.ceil(Math.max(long(minus(corners[1], corners[0])) / width, long(minus(corners[3], corners[0])) / height)), 1, 4)
  const { width: W, height: H, data } = photo
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const sum = [0, 0, 0]
    for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
      const [px, py] = at((x + (i + 0.5) / n) / width, (y + (j + 0.5) / n) / height)
      const [fx, fy] = [clamp(px - 0.5, 0, W - 1), clamp(py - 0.5, 0, H - 1)]
      const [x0, y0] = [Math.floor(fx), Math.floor(fy)]
      const [x1, y1] = [Math.min(W - 1, x0 + 1), Math.min(H - 1, y0 + 1)]
      const [tx, ty] = [fx - x0, fy - y0]
      for (let k = 0; k < 3; k += 1) {
        const top = data[(y0 * W + x0) * 4 + k] * (1 - tx) + data[(y0 * W + x1) * 4 + k] * tx
        const low = data[(y1 * W + x0) * 4 + k] * (1 - tx) + data[(y1 * W + x1) * 4 + k] * tx
        sum[k] += top * (1 - ty) + low * ty
      }
    }
    const o = (y * width + x) * 4
    for (let k = 0; k < 3; k += 1) out[o + k] = sum[k] / (n * n)
    out[o + 3] = 255
  }
  return { width, height, data: out }
}

/** The mean of each colour over a box of points. */
function meanOf({ width, data }, x0, y0, x1, y1) {
  const sum = [0, 0, 0]
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) for (let k = 0; k < 3; k += 1) sum[k] += data[(y * width + x) * 4 + k]
  return sum.map(v => v / Math.max(1, (x1 - x0) * (y1 - y0)))
}

/** Light that falls off from one side to the other taken out, by what opposite edges should have in common. */
export function evenLight(p) {
  const { width: w, height: h } = p
  const [sx, sy] = [Math.max(1, Math.round(w * 0.06)), Math.max(1, Math.round(h * 0.06))]
  const ratio = (a, b) => a.map((v, k) => clamp(Math.log((b[k] + 1) / (v + 1)), -1.2, 1.2))
  const across = ratio(meanOf(p, 0, 0, sx, h), meanOf(p, w - sx, 0, w, h))
  const down = ratio(meanOf(p, 0, 0, w, sy), meanOf(p, 0, h - sy, w, h))
  const data = new Uint8ClampedArray(p.data)
  for (let k = 0; k < 3; k += 1) {
    const along = Float32Array.from({ length: w }, (_, x) => Math.exp(-across[k] * ((x + 0.5) / w - 0.5)))
    for (let y = 0; y < h; y += 1) {
      const by = Math.exp(-down[k] * ((y + 0.5) / h - 0.5))
      for (let x = 0; x < w; x += 1) { const o = (y * w + x) * 4 + k; data[o] = p.data[o] * along[x] * by }
    }
  }
  return { width: w, height: h, data }
}

const turnedOver = p => {
  const data = new Uint8ClampedArray(p.data.length)
  for (let y = 0; y < p.height; y += 1) for (let x = 0; x < p.width; x += 1) for (let k = 0; k < 4; k += 1) data[(x * p.height + y) * 4 + k] = p.data[(y * p.width + x) * 4 + k]
  return { width: p.height, height: p.width, data }
}
const bothWays = (p, how) => turnedOver(how(turnedOver(how(p))))

/** The left and right edge brought to what is half way between them, less and less further in. */
function met(p) {
  const { width: w, height: h } = p
  const reach = Math.max(2, Math.round(w * 0.05))
  const data = new Uint8ClampedArray(p.data)
  const gap = (y, k) => { let s = 0; let n = 0; for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j += 1) { s += p.data[(j * w + w - 1) * 4 + k] - p.data[j * w * 4 + k]; n += 1 } return s / n / 2 }
  for (let y = 0; y < h; y += 1) for (let k = 0; k < 3; k += 1) {
    const half = gap(y, k)
    for (let x = 0; x < reach; x += 1) {
      const by = half * (1 - x / reach) ** 2
      data[(y * w + x) * 4 + k] += by
      data[(y * w + w - 1 - x) * 4 + k] -= by
    }
  }
  return { width: w, height: h, data }
}

export const OVERLAP = 0.16 // of a piece of stone or wood that fades into its other end
/** The right end laid over the left one and faded into it: narrower by that much. */
function faded(p) {
  const { width: w, height: h } = p
  const m = Math.max(1, Math.round(w * OVERLAP))
  const W = w - m
  const data = new Uint8ClampedArray(W * h * 4)
  for (let y = 0; y < h; y += 1) for (let x = 0; x < W; x += 1) for (let k = 0; k < 4; k += 1) {
    const own = p.data[(y * w + x) * 4 + k]
    const t = x < m ? (x + 0.5) / m : 1
    const s = t * t * (3 - 2 * t)
    data[(y * W + x) * 4 + k] = x < m ? own * s + p.data[(y * w + W + x) * 4 + k] * (1 - s) : own
  }
  return { width: W, height: h, data }
}

/** A photo taken in too little light, brighter: 1 leaves it, 2 lifts the middle a lot. White and black stay. */
export function lighter(p, by) {
  if (by === 1) return p
  const to = Uint8ClampedArray.from({ length: 256 }, (_, v) => 255 * (v / 255) ** (1 / by))
  return { width: p.width, height: p.height, data: p.data.map((v, i) => (i % 4 === 3 ? v : to[v])) }
}

/**
 * The piece as it goes on a wall again and again: { picture, part } where `part` is how much
 * of what was marked is left each way. `whole`: whole tiles or panels, whose edges meet as
 * they are; else a part of something without an end, such as stone, which is faded into itself.
 * `light`: lighter()'s.
 */
export function repeating(photo, corners, width, height, whole, light = 1) {
  const p = lighter(evenLight(flatten(photo, corners, width, height)), light)
  if (whole) return { picture: bothWays(p, met), part: [1, 1] }
  const picture = bothWays(p, faded)
  return { picture, part: [picture.width / width, picture.height / height] }
}

const hex = c => '#' + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')
/** The colours of a picture, the most of it first: [{ colour: '#rrggbb', share }], those alike as one. */
export function coloursOf(p, most = 8) {
  const step = Math.max(1, Math.floor(Math.sqrt(p.width * p.height / 6000)))
  const spots = []
  for (let y = step >> 1; y < p.height; y += step) for (let x = step >> 1; x < p.width; x += step) { const o = (y * p.width + x) * 4; spots.push([p.data[o], p.data[o + 1], p.data[o + 2]]) }
  if (!spots.length) return []
  const far = (a, b) => (a[0] - b[0]) ** 2 * 0.3 + (a[1] - b[1]) ** 2 * 0.59 + (a[2] - b[2]) ** 2 * 0.11
  const mean = list => [0, 1, 2].map(k => list.reduce((n, s) => n + s[k], 0) / list.length)
  // From the mean on, each next one is what is least like those there are.
  let mids = [mean(spots)]
  const off = spots.map(s => far(s, mids[0]))
  while (mids.length < Math.min(most * 2, spots.length)) {
    const i = off.reduce((best, v, n) => (v > off[best] ? n : best), 0)
    if (off[i] < 60) break
    mids.push(spots[i])
    spots.forEach((s, n) => { off[n] = Math.min(off[n], far(s, spots[i])) })
  }
  let own = []
  for (let round = 0; round < 8; round += 1) {
    own = mids.map(() => [])
    for (const s of spots) { let best = 0; for (let i = 1; i < mids.length; i += 1) if (far(s, mids[i]) < far(s, mids[best])) best = i; own[best].push(s) }
    mids = mids.map((m, i) => (own[i].length ? mean(own[i]) : m))
  }
  const list = mids.map((m, i) => ({ m, n: own[i].length })).filter(c => c.n).sort((a, b) => b.n - a.n)
  const out = []
  for (const c of list) {
    const like = out.find(o => far(o.m, c.m) < 90)
    if (like) { like.m = like.m.map((v, k) => (v * like.n + c.m[k] * c.n) / (like.n + c.n)); like.n += c.n } else out.push({ ...c })
  }
  return out.slice(0, most).map(c => ({ colour: hex(c.m), share: Math.round(c.n / spots.length * 1000) / 1000 }))
}
