// A piece of wall with a shape of its own (docs/RESTAURANT_SCENE.md 33): a thing
// on the plan, of kind 'wallPiece', drawn from above (options.from 'above': an
// outline as high as its z) or from its front ('front': a shape as thick as it is
// deep). options.shape is that shape's corners as shares of the thing's own box,
// 0 to 1: from its left as someone in front of it sees it, and from its back to
// its front (above) or from its foot to its top (front). So whatever moves, turns
// or sizes a thing does it to this one. options.finish, band and foot are a wall's.
// Changing its shape is pieceEdit.js, which reads what this is read by (frame.js, plan.js).

import { areaOf, crossesItself, far, rightWay, sidesOf } from './shape.js'
import { MAX_POINTS } from './sizes.js'

export const isWallPiece = item => item?.kind === 'wallPiece'
export const fromFront = item => item.options?.from === 'front'

const LEAST = 1e-4 // of its box: less is no shape
/** Corners that can be drawn: in their box, each its own, no lines that cross. */
export const isShape = s => Array.isArray(s) && s.length >= 3 && s.length <= MAX_POINTS && s.every(p => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'number' && v >= 0 && v <= 1))
  && sidesOf(s).every(([a, b]) => far(a, b) > LEAST) && areaOf(s) > LEAST && !crossesItself(s)

const BOX = [[0, 0], [1, 0], [1, 1], [0, 1]]
/**
 * Its corners in millimetres in its own frame, always the same way round: from its middle to the
 * right as someone in front of it sees it, and out to its front (above), or up from its level's floor (front).
 */
export function pointsOf(item) {
  const [w, d] = item.size
  const [z1, z2] = item.z
  const up = fromFront(item)
  return rightWay((item.options?.shape || BOX).map(([a, b]) => [(a - 0.5) * w, up ? z1 + b * (z2 - z1) : (b - 0.5) * d].map(v => Math.round(v * 10) / 10)))
}

/** For frameOf(): what one drawn from above covers of the floor, in metres. */
export const footOf = (item, f) => (fromFront(item) ? {} : { outline: pointsOf(item).map(([a, b]) => [0, 1].map(k => f.mid[k] + (f.right[k] * a + f.n[k] * b) / 1000)) })

/** From how low to how high a shape is at a spot across it: [[low, high]], more than one where it has a dent. */
export function standsAt(pts, x) {
  const ups = sidesOf(pts).filter(([a, b]) => a[0] > x !== b[0] > x).map(([a, b]) => a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])).sort((p, q) => p - q)
  return ups.flatMap((v, i) => (i % 2 ? [[ups[i - 1], v]] : []))
}

const SLICE = 200 // millimetres of a slanting edge taken as one
const known = new WeakMap()
/** What of it is in people's way, as things: itself, or one drawn from its front as upright slices, so that nobody walks into a slant that is over their head. */
export function slicesOf(item) {
  if (!fromFront(item)) return [item]
  if (known.has(item)) return known.get(item)
  const r = typeof item.faces === 'number' ? item.faces : { east: 90, north: 180, west: -90 }[item.faces] ?? 0
  const right = [Math.cos(r * Math.PI / 180), -Math.sin(r * Math.PI / 180)]
  const pts = pointsOf(item)
  const ends = [...new Set(pts.map(p => p[0]))].sort((a, b) => a - b)
  const step = Math.max(SLICE, item.size[0] / 24)
  const cuts = ends.slice(1).flatMap((to, i) => { const from = ends[i]; const n = Math.max(1, Math.ceil((to - from) / step)); return Array.from({ length: n }, (_, k) => [from + (to - from) * k / n, from + (to - from) * (k + 1) / n]) }).filter(([a, b]) => b - a > 1)
  const runs = []
  for (const [from, to] of cuts) for (const [low, high] of standsAt(pts, (from + to) / 2)) {
    const last = runs.findLast(s => Math.abs(s.to - from) < 1 && Math.abs(s.low - low) < 1 && Math.abs(s.high - high) < 1)
    if (last) last.to = to
    else runs.push({ from, to, low, high })
  }
  const out = runs.map(s => ({ level: item.level, faces: item.faces, size: [s.to - s.from, item.size[1]], spot: item.spot.map((v, k) => v + right[k] * (s.from + s.to) / 2), z: [s.low, s.high] }))
  known.set(item, out)
  return out
}
