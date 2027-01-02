// Shapes on the floor (docs/RESTAURANT_SCENE.md 12): outlines as lists of [x, y]
// corners, in whatever unit the caller has. Plain arithmetic, one place for it.

export const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
export const far = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1])
export const along = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
export const sidesOf = pts => pts.map((p, i) => [p, pts[(i + 1) % pts.length]])

export function inside(pts, [x, y]) {
  let odd = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [[ax, ay], [bx, by]] = [pts[i], pts[j]]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd
  }
  return odd
}

/** How far a point is from a line between two points, the nearest spot on it, and how far along that is (0 to 1). */
export function toLine(p, [a, b]) {
  const long = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / long))
  const near = along(a, b, t)
  return { far: far(near, p), near, t }
}

/** Twice the area, over 0 when the inside is on the right as the outline is walked on the sheet (y down): the way a room's walls run. */
export const turned = pts => pts.reduce((n, [x, y], i) => { const [a, b] = pts[(i + 1) % pts.length]; return n + x * b - a * y }, 0)
export const areaOf = pts => Math.abs(turned(pts)) / 2
export const rightWay = pts => (turned(pts) < 0 ? [...pts].reverse() : pts)

/** Two lines that cross, more than by touching. */
export const linesCross = ([a, b], [c, d]) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0

/**
 * What is left of the line a to b: the pieces [[p, q]] whose middles `keep`. It may change where an `outlines` line crosses
 * it and beside each of their corners.
 */
export function piecesOf(a, b, outlines, keep) {
  const long = far(a, b)
  if (long < 1e-9) return []
  const at = [0, 1]
  for (const pts of outlines) {
    for (const [p, q] of sidesOf(pts)) {
      const [d, e] = [cross(a, b, p), cross(a, b, q)]
      if ((d > 0) !== (e > 0) && Math.abs(d - e) > 1e-12) { const [x, y] = along(p, q, d / (d - e)); at.push(((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / long ** 2) }
      at.push(((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / long ** 2)
    }
  }
  const cuts = [...new Set(at.filter(t => t >= 0 && t <= 1))].sort((p, q) => p - q)
  const out = []
  cuts.slice(1).forEach((t, i) => {
    const from = cuts[i]
    if ((t - from) * long < 1e-4 || !keep(along(a, b, (from + t) / 2))) return
    if (out.length && from - out.at(-1)[1] < 1e-4 / long) out.at(-1)[1] = t
    else out.push([from, t])
  })
  return out.map(([p, q]) => [along(a, b, p), along(a, b, q)])
}

/** An outline whose own lines cross. */
export function crossesItself(pts) {
  const sides = sidesOf(pts)
  return sides.some((s, i) => sides.some((t, j) => j > i + 1 && linesCross(s, t)))
}

/** An outline as triangles. One that crosses itself gives what can be made of it, and always ends. */
export function triangles(outline) {
  if (outline.length < 3) return []
  const pts = rightWay(outline)
  const left = pts.map((_, i) => i)
  const out = []
  const within = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0
  while (left.length > 3) {
    let ear = -1
    for (let i = 0; i < left.length && ear < 0; i += 1) {
      const [a, b, c] = [-1, 0, 1].map(k => pts[left[(i + k + left.length) % left.length]])
      if (cross(a, b, c) <= 1e-12) continue
      if (left.some(k => { const p = pts[k]; return [a, b, c].every(q => far(p, q) > 1e-9) && within(p, a, b, c) })) continue
      ear = i
    }
    // No ear left: a corner that is no corner goes, or whichever is first.
    if (ear < 0) ear = Math.max(0, left.findIndex((_, i) => { const [a, b, c] = [-1, 0, 1].map(k => pts[left[(i + k + left.length) % left.length]]); return Math.abs(cross(a, b, c)) <= 1e-12 }))
    const tri = [-1, 0, 1].map(k => pts[left[(ear + k + left.length) % left.length]])
    if (Math.abs(cross(...tri)) > 1e-12) out.push(tri)
    left.splice(ear, 1)
  }
  const last = left.map(i => pts[i])
  if (Math.abs(cross(...last)) > 1e-12) out.push(last)
  return out
}

/** The part of a piece with no dents that is on one side of the line a to b: `side` 1 its right on the sheet, -1 its left. Null for none of it. */
export function half(piece, a, b, side) {
  const out = []
  piece.forEach((p, i) => {
    const q = piece[(i + 1) % piece.length]
    const [d, e] = [cross(a, b, p) * side, cross(a, b, q) * side]
    if (d >= 0) out.push(p)
    if ((d > 0 && e < 0) || (d < 0 && e > 0)) out.push(along(p, q, d / (d - e)))
  })
  return out.length > 2 && areaOf(out) > 1e-9 ? out : null
}

/** Whether an outline goes in somewhere, or has too little to it to say. */
const hollow = pts => { const on = rightWay(pts); return areaOf(pts) < 1e-9 || sidesOf(on).some(([a, b], i) => cross(a, b, on[(i + 2) % on.length]) < -1e-12) }

/** An outline with holes cut in it, as pieces with no dents. The holes may touch it, cross it or lie over one another. */
export function cutOut(outline, holes) {
  let pieces = triangles(outline)
  // One without a hollow is cut whole, any other a triangle at a time.
  for (const hole of holes.flatMap(h => (hollow(h) ? triangles(h) : [rightWay(h)]))) {
    pieces = pieces.flatMap(piece => {
      const kept = []
      let rest = piece
      for (const [a, b] of sidesOf(hole)) {
        const out = half(rest, a, b, -1)
        if (out) kept.push(out)
        rest = half(rest, a, b, 1)
        // Nothing of the hole in this piece after all: it stays whole.
        if (!rest) return [piece]
      }
      return kept
    })
  }
  return pieces
}

/** What a corner of an outline becomes when it is rounded off by a radius, as far as its sides are long enough: short straight pieces. Null where nothing can be. */
export function roundedOff(outline, i, radius) {
  const n = outline.length
  const [a, b, c] = [-1, 0, 1].map(k => outline[(i + k + n) % n])
  const [p, q] = [a, c].map(e => { const l = far(b, e) || 1; return [(e[0] - b[0]) / l, (e[1] - b[1]) / l] })
  const turn = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1]))) / 2
  if (turn > 1.55 || turn < 0.05) return null
  const cut = Math.min(radius / Math.tan(turn), far(a, b) * 0.48, far(b, c) * 0.48)
  const r = cut * Math.tan(turn)
  if (cut < 50) return null
  const mid = [p[0] + q[0], p[1] + q[1]]
  const l = Math.hypot(...mid)
  const centre = [b[0] + mid[0] / l * r / Math.sin(turn), b[1] + mid[1] / l * r / Math.sin(turn)]
  const [from, to] = [p, q].map(v => [b[0] + v[0] * cut, b[1] + v[1] * cut])
  const start = Math.atan2(from[1] - centre[1], from[0] - centre[0])
  const end = Math.atan2(to[1] - centre[1], to[0] - centre[0])
  const way = Math.atan2(Math.sin(end - start), Math.cos(end - start))
  const pieces = Math.max(2, Math.min(12, Math.ceil(Math.abs(way) / (Math.PI / 12))))
  return Array.from({ length: pieces + 1 }, (_, k) => [centre[0] + Math.cos(start + way * k / pieces) * r, centre[1] + Math.sin(start + way * k / pieces) * r].map(Math.round))
}

/** A side a to b bowed out by `bow` at its middle (in, under 0), its inside being on its right: both ends and what is between, pieces of about `piece`. Null where nothing can be. */
export function bowed(a, b, bow, piece = 500) {
  const long = far(a, b)
  const h = Math.max(-long / 2, Math.min(long / 2, bow))
  if (Math.abs(h) < 20 || long < 300) return null
  const r = (long * long / 4 + h * h) / (2 * Math.abs(h))
  const turn = 2 * Math.atan(2 * Math.abs(h) / long)
  const pieces = 2 * Math.max(2, Math.min(12, Math.ceil(turn * r / piece)))
  const e = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
  const out = [e[1] * Math.sign(h), -e[0] * Math.sign(h)]
  const m = along(a, b, 0.5)
  return Array.from({ length: pieces + 1 }, (_, k) => {
    if (!k) return a
    if (k === pieces) return b
    const t = -turn + 2 * turn * k / pieces
    const [x, y] = [Math.sin(t) * r, Math.cos(t) * r - (r - Math.abs(h))]
    return [m[0] + e[0] * x + out[0] * y, m[1] + e[1] * x + out[1] * y].map(Math.round)
  })
}

/** The smallest outline without a hollow round some points. */
export function hull(points) {
  const all = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = list => {
    const out = []
    for (const p of list) {
      while (out.length > 1) { const [a, b] = out.slice(-2); if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9) break; out.pop() }
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(all), ...half(all.reverse())]
}
