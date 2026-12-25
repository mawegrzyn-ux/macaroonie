// Where things on a floor plan stand and which way they look, where the real
// screens are on them, and how a camera sees the floor (docs/RESTAURANT_SCENE.md,
// How it is drawn). Plain arithmetic in metres with no 3D library, so it is
// tested in Node: x to the right on the plan, y down the sheet, z up.

import { MAX_IN_A_ROW } from './plan.js'

const M = 0.001
const WAYS = { south: 0, east: 90, north: 180, west: -90 }
export const degreesOf = faces => (typeof faces === 'number' ? faces : WAYS[faces] ?? 0)

/** Middle, size [along its front, front to back] and direction of an item, in metres. */
export function frameOf(item) {
  const r = degreesOf(item.faces) * Math.PI / 180
  // `n` is the way its front looks, `right` along the front as someone facing it sees it.
  const n = [Math.sin(r), Math.cos(r)]
  const right = [Math.cos(r), -Math.sin(r)]
  if (item.at) {
    const [x1, y1, x2, y2] = item.at.map(v => v * M)
    const across = Math.abs(n[1]) > 0.7
    return { mid: [(x1 + x2) / 2, (y1 + y2) / 2], size: across ? [x2 - x1, y2 - y1] : [y2 - y1, x2 - x1], n, right }
  }
  if (item.spot) return { mid: item.spot.map(v => v * M), size: item.size.map(v => v * M), n, right }
  const pts = item.outline.map(p => p.map(v => v * M))
  const [lo, hi] = [Math.min, Math.max].map(f => [0, 1].map(k => f(...pts.map(p => p[k]))))
  return { mid: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], size: [hi[0] - lo[0], hi[1] - lo[1]], n, right, outline: pts }
}

/** The corners an item covers on the floor. Stairs cover what is in people's way (options.base): they walk under the rest. */
export function footprintOf(item) {
  if (item.kind === 'staircase' && item.options?.base) return footprintOf({ ...item.options.base, faces: item.faces })
  const f = frameOf(item)
  if (f.outline) return f.outline
  const at = (a, d) => [f.mid[0] + f.right[0] * a + f.n[0] * d, f.mid[1] + f.right[1] * a + f.n[1] * d]
  const [w, d] = f.size.map(v => v / 2)
  return [at(-w, d), at(w, d), at(w, -d), at(-w, -d)]
}

/** An item's heights in metres: [bottom, top]. */
export const heightsOf = item => (item.z || [0, 900]).map(v => v * M)

/**
 * How far in front of its middle a flat screen's face is. A screen on an arm
 * takes up more depth on the plan than the screen itself: the arm is behind it.
 */
export const SCREEN_THICK = 0.05
export const screenFront = depth => (depth > 0.12 ? SCREEN_THICK / 2 : depth / 2)

/**
 * A kiosk in metres, after the Acrelec K27 Lite: a 27 inch screen on
 * end over a small box, on a slim post. The plan says where it stands; its size is the machine's.
 * With options.sides 2 it is two kiosks back to back in one body: two screens,
 * two places, two devices.
 */
export function kioskOf(item) {
  const [W] = frameOf(item).size
  const [z1, z2] = heightsOf(item)
  const both = item.options?.sides === 2
  const wide = Math.min(0.385, W)
  const high = Math.min(1.748, z2 - z1)
  const deep = both ? 0.18 : 0.115
  const screen = { wide: wide * 0.872, tall: Math.min(0.59, high * 0.34), drop: 0.02 }
  return { both, wide, high, deep, base: z1, screen, top: z1 + high - screen.drop }
}
/** The place of a two sided kiosk's back. Its front keeps the kiosk's own id, so a link stays when a side is added. */
export const backOf = id => id + ':back'

/**
 * The screens on the plan that show something real: { key, item, wide, tall,
 * o, u, v, n } in metres. `o` is the top left corner as someone in front of it
 * sees it, `u` runs along its top, `v` down its side, `n` is the way it looks.
 * `key` is its place (placesOf()).
 */
export function slotsOf(plan) {
  const out = []
  for (const item of plan.items || []) {
    const f = frameOf(item)
    const [W, D] = f.size
    const [z1, z2] = heightsOf(item)
    const put = (key, [a1, a2], [lo, hi], depth, way = 1) => {
      if (a2 - a1 <= 0.01 || hi - lo <= 0.01) return
      // `way` -1 is the back: seen from behind, left and right change places.
      const [n, right] = [f.n, f.right].map(d => d.map(v => v * way))
      const at = [f.mid[0] + right[0] * a1 + n[0] * depth, f.mid[1] + right[1] * a1 + n[1] * depth, hi]
      out.push({ key, item: item.id, wide: a2 - a1, tall: hi - lo, o: at, u: [right[0] * (a2 - a1), right[1] * (a2 - a1), 0], v: [0, 0, lo - hi], n: [n[0], n[1], 0] })
    }
    if (item.kind === 'kiosk') {
      const { both, deep, screen, top } = kioskOf(item)
      const at = [[-screen.wide / 2, screen.wide / 2], [top - screen.tall, top], deep / 2 + 0.004]
      put(item.id, ...at)
      if (both) put(backOf(item.id), ...at, -1)
    }
    if (item.kind === 'statusScreen' || item.kind === 'screen') put(item.id, [-W / 2 + 0.025, W / 2 - 0.025], [z1 + 0.025, z2 - 0.025], screenFront(D) + 0.006)
    if (item.kind === 'menuScreens') {
      const n = Math.min(item.options?.count || 3, MAX_IN_A_ROW)
      for (let i = 0; i < n; i += 1) put(item.id + ':' + (i + 1), [-W / 2 + i * W / n + 0.03, -W / 2 + (i + 1) * W / n - 0.03], [z1 + 0.025, z2 - 0.025], screenFront(D) + 0.006)
    }
  }
  return out
}

/**
 * The CSS matrix3d that lays a page of w x h pixels exactly on a slot as the
 * camera sees it. `m` is the camera's projection times its view, 16 numbers by
 * column (as three.js keeps them) for points [x, z, y]; W x H is the picture.
 */
export function screenMatrix(m, { o, u, v }, w, h, W, H) {
  const clip = ([x, y, z], point) => [0, 1, 3].map(k => m[k] * x + m[k + 4] * z + m[k + 8] * y + (point ? m[k + 12] : 0))
  const col = ([x, y, cw]) => [(x + cw) / 2 * W, (cw - y) / 2 * H, 0, cw]
  // Divided by the corner's own depth: CSS keeps few digits.
  const corner = col(clip(o, true))
  const k = 1 / corner[3]
  return [...col(clip(u)).map(n => n / w), ...col(clip(v)).map(n => n / h), 0, 0, 1, 0, ...corner].map((n, i) => (i === 10 ? 1 : n * k))
}

/**
 * The nearest a camera can stand and still see every point. `axes` are the
 * camera's right, up and forward; `tan` half its angle's tangent, across and
 * up. Returns { dist, side, rise }: how far back from `about`, and how far it
 * shifts along right and up so that the points sit in the middle.
 */
export function fitView(points, about, { right, up, forward }, [tanX, tanY]) {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const seen = points.map(p => p.map((v, i) => v - about[i])).map(p => [dot(p, right), dot(p, up), dot(p, forward)])
  const room = (axis, tan, dist) => {
    const reach = seen.map(p => tan * Math.max(0, dist + p[2]))
    return [Math.max(...seen.map((p, i) => p[axis] - reach[i])), Math.min(...seen.map((p, i) => p[axis] + reach[i]))]
  }
  let [near, far] = [0, 1000]
  for (let i = 0; i < 40; i += 1) {
    const mid = (near + far) / 2
    const [a, b] = [room(0, tanX, mid), room(1, tanY, mid)]
    if (a[0] <= a[1] && b[0] <= b[1]) far = mid
    else near = mid
  }
  const [a, b] = [room(0, tanX, far), room(1, tanY, far)]
  return { dist: far, side: (a[0] + a[1]) / 2, rise: (b[0] + b[1]) / 2 }
}
