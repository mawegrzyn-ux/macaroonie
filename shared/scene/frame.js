// Where things on a floor plan stand and which way they look, where the real
// screens are on them, and how a camera sees the floor (docs/RESTAURANT_SCENE.md,
// How it is drawn). Plain arithmetic in metres with no 3D library, so it is
// tested in Node: x to the right on the plan, y down the sheet, z up.

import { footOf, isWallPiece, slicesOf } from './piece.js'
import { MAX_IN_A_ROW } from './plan.js'
import { chairOf, reachWith, seatsOf, thingFor } from './seats.js'
import { hull } from './shape.js'
import { standsOn } from './things.js'

const M = 0.001
const ROUND = 32 // corners of a round hole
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
  if (item.spot) {
    const f = { mid: item.spot.map(v => v * M), size: item.size.map(v => v * M), n, right }
    // A piece of wall drawn from above covers its own shape, not the oblong round it.
    return isWallPiece(item) ? { ...f, ...footOf(item, f) } : f
  }
  const pts = item.outline.map(p => p.map(v => v * M))
  const [lo, hi] = [Math.min, Math.max].map(f => [0, 1].map(k => f(...pts.map(p => p[k]))))
  return { mid: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], size: [hi[0] - lo[0], hi[1] - lo[1]], n, right, outline: pts }
}

/**
 * How a thing that isn't upright lies: `lean` brings its top to its front (below 0 to its back), `tip` to its right as
 * someone in front of it sees it, both in degrees; tipped first, then leant, then turned (`faces`). Null for an upright one.
 * Its middle stays where it is over the floor. What stands or lies keeps its lowest point where it was, what hangs from
 * the ceiling its highest, and what is on a wall its middle. In metres:
 *   { lean, tip (radians), about (how high its middle is upright), rise (how much higher it is as it lies),
 *     spread: [left, right, back, front] from its middle, outline (what it covers of the floor), z: [low, high],
 *     point([x, y, z]), way([x, y, z]) (a place on it, and a direction, from upright to as it lies) }
 */
export function leanOf(item) {
  if (!item.lean && !item.tip) return null
  const f = frameOf(item)
  const [z1, z2] = heightsOf(item)
  const about = (z1 + z2) / 2
  const [lean, tip] = [item.lean || 0, item.tip || 0].map(d => d * Math.PI / 180)
  const [cl, sl, ct, st] = [Math.cos(lean), Math.sin(lean), Math.cos(tip), Math.sin(tip)]
  /** Along its front, out of it and up, as it lies. */
  const lay = (a, b, c) => { const [a1, c1] = [a * ct + c * st, c * ct - a * st]; return [a1, b * cl + c1 * sl, c1 * cl - b * sl] }
  const own = ([x, y]) => [x * f.right[0] + y * f.right[1], x * f.n[0] + y * f.n[1]]
  const [l, r, b, d] = f.outline ? [] : reachWith(item, f.size)
  const flat = f.outline ? f.outline.map(p => own([p[0] - f.mid[0], p[1] - f.mid[1]])) : [[l, d], [r, d], [r, b], [l, b]]
  const corners = flat.flatMap(([a, o]) => [z1, z2].map(z => lay(a, o, z - about)))
  const [low, high] = [Math.min, Math.max].map(g => about + g(...corners.map(c => c[2])))
  const on = standsOn(item)
  const rise = on === 'wall' ? 0 : on === 'ceiling' ? z2 - high : z1 - low
  const way = ([x, y, z]) => { const [a, o, up] = lay(...own([x, y]), z); return [a * f.right[0] + o * f.n[0], a * f.right[1] + o * f.n[1], up] }
  return {
    lean, tip, about, rise, way,
    spread: [0, 0, 1, 1].map((k, i) => (i % 2 ? Math.max : Math.min)(...corners.map(c => c[k]))),
    outline: hull(corners.map(([a, o]) => [0, 1].map(k => f.mid[k] + a * f.right[k] + o * f.n[k]))),
    z: [low + rise, high + rise],
    point: ([x, y, z]) => way([x - f.mid[0], y - f.mid[1], z - about]).map((v, i) => v + [f.mid[0], f.mid[1], about + rise][i]),
  }
}

/** From how low to how high a thing is as it stands or lies, in millimetres. */
export const reachesOf = item => leanOf(item)?.z.map(v => v / M) || item.z || [0, 900]

/** The corners an item covers on the floor. Stairs cover what is in people's way (options.base): they walk under the rest. A table's are its seats' too. */
export function footprintOf(item) {
  if (item.kind === 'staircase' && item.options?.base) return footprintOf({ ...item.options.base, faces: item.faces })
  const lies = leanOf(item)
  if (lies) return lies.outline
  const f = frameOf(item)
  if (f.outline) return f.outline
  const at = (a, d) => [f.mid[0] + f.right[0] * a + f.n[0] * d, f.mid[1] + f.right[1] * a + f.n[1] * d]
  // A round hole in a floor, as corners.
  if (item.kind === 'void' && item.options?.round) return Array.from({ length: ROUND }, (_, i) => at(Math.sin(i / ROUND * 2 * Math.PI) * f.size[0] / 2, Math.cos(i / ROUND * 2 * Math.PI) * f.size[1] / 2))
  const [l, r, b, d] = reachWith(item, f.size)
  return [at(l, d), at(r, d), at(r, b), at(l, b)]
}

/**
 * A cold room as it is built, in metres and in its own frame ([along its front, out of it] from its middle): how wide its
 * `door` is and where `at` along its front, `open` when it is large enough to go in, its `walls` and the `gaps` in them
 * (its door, and where another cold room's door comes out in here: options.ways, cold.js), each { side, mid, size }.
 */
export function coldRoomOf(item) {
  const [w, d] = frameOf(item).size
  const [door, wall] = [Math.min(0.95, w - 0.5), 0.1]
  const at = ({ left: -1, right: 1 }[item.options?.door] || 0) * Math.max(0, (w - door) / 2 - 0.2)
  const holes = { front: door > 0.3 ? [[at, door]] : [], back: [], left: [], right: [] }
  for (const g of item.options?.ways || []) holes[g.side]?.push([g.at * M, g.wide * M])
  const [walls, gaps] = [[], []]
  for (const [side, long] of [['back', w], ['left', d], ['right', d], ['front', w]]) {
    const off = { back: -(d - wall) / 2, front: (d - wall) / 2, left: -(w - wall) / 2, right: (w - wall) / 2 }[side]
    const piece = (from, to) => { const [mid, size] = [[(from + to) / 2, off], [to - from, wall]]; return ['left', 'right'].includes(side) ? { side, mid: mid.reverse(), size: size.reverse() } : { side, mid, size } }
    let from = -long / 2
    for (const [mid, wide] of holes[side].sort((a, b) => a[0] - b[0])) {
      if (mid - wide / 2 - from > 0.01) walls.push(piece(from, mid - wide / 2))
      gaps.push(piece(mid - wide / 2, mid + wide / 2))
      from = Math.max(from, mid + wide / 2)
    }
    if (long / 2 - from > 0.01) walls.push(piece(from, long / 2))
  }
  return { door, at, wall, open: w >= 1.4 && d >= 1.1, walls, gaps }
}
/** What of a thing is in people's way, as things: itself, or the walls of one they walk into. One that leans or lies is what it covers of the floor. */
export function solidsOf(item) {
  const lies = leanOf(item)
  if (lies) return [{ level: item.level, z: lies.z.map(v => v / M), faces: degreesOf(item.faces), outline: lies.outline.map(p => p.map(v => v / M)) }]
  if (isWallPiece(item)) return slicesOf(item)
  if (item.kind !== 'coldRoom' || item.outline || !coldRoomOf(item).open) return [item]
  const f = frameOf(item)
  return coldRoomOf(item).walls.map(({ mid: [a, b], size }) => ({ level: item.level, z: item.z, faces: degreesOf(item.faces), spot: [0, 1].map(k => (f.mid[k] + f.right[k] * a + f.n[k] * b) / M), size: size.map(v => v / M) }))
}

/** The seats that come with a table as corners on the floor, and the table's own: { seats: [corners], table: corners }; null for anything else, and for one that leans or lies. */
export function tableOf(item) {
  if (!(item.options?.seats > 0) || leanOf(item)) return null
  const f = frameOf(item)
  const size = thingFor(chairOf(item)).size
  const seats = seatsOf(item, f.size).map(s => footprintOf({ faces: degreesOf(item.faces) + s.turn * 180 / Math.PI, size, spot: [0, 1].map(k => (f.mid[k] + f.right[k] * s.x + f.n[k] * s.z) / M) }))
  return { seats, table: footprintOf({ ...item, options: {} }) }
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
/**
 * A till, after the Oracle Workstation 8, seen from its side: each point is
 * [forward, up] in metres from the middle of its foot, before `scale`. Its
 * screen lies on the plate from `ridge` down to `front`, `lift` above it.
 */
export function tillOf(item) {
  const tall = item.options?.stand === 'tall'
  const up = tall ? 0.2 : 0
  // A little over life size, or it is lost in the picture.
  return { tall, scale: 1.2, ridge: [-0.07, 0.15 + up], front: [0.15, 0.035 + up], back: [-0.2, 0.006], wide: 0.314, edge: 0.008, lift: 0.0262 }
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
    const first = out.length
    const put = (key, [a1, a2], [lo, hi], depth, way = 1) => {
      if (a2 - a1 <= 0.01 || hi - lo <= 0.01) return
      // `way` -1 is the back: seen from behind, left and right change places.
      const [n, right] = [f.n, f.right].map(d => d.map(v => v * way))
      const at = [f.mid[0] + right[0] * a1 + n[0] * depth, f.mid[1] + right[1] * a1 + n[1] * depth, hi]
      out.push({ key, item: item.id, level: item.level, wide: a2 - a1, tall: hi - lo, o: at, u: [right[0] * (a2 - a1), right[1] * (a2 - a1), 0], v: [0, 0, lo - hi], n: [n[0], n[1], 0] })
    }
    if (item.kind === 'till') {
      const { scale: s, ridge, front, wide, edge, lift } = tillOf(item)
      const long = Math.hypot(front[0] - ridge[0], front[1] - ridge[1])
      const [along, down] = [(front[0] - ridge[0]) / long, (ridge[1] - front[1]) / long]
      const tall = long - 2 * edge
      // Its top edge: off the ridge by the frame, and up off the plate.
      const [ahead, high] = [(ridge[0] + along * edge + down * lift) * s, z1 + (ridge[1] - down * edge + along * lift) * s]
      const at = [0, 1].map(i => f.mid[i] + f.n[i] * ahead - f.right[i] * wide * s / 2)
      out.push({
        key: item.id, item: item.id, level: item.level, wide: wide * s, tall: tall * s, o: [...at, high],
        u: [f.right[0] * wide * s, f.right[1] * wide * s, 0], v: [f.n[0] * along * tall * s, f.n[1] * along * tall * s, -down * tall * s],
        n: [f.n[0] * down, f.n[1] * down, along],
      })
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
    const lies = out.length > first && leanOf(item)
    if (lies) for (const s of out.slice(first)) Object.assign(s, { o: lies.point(s.o), u: lies.way(s.u), v: lies.way(s.v), n: lies.way(s.n) })
    // On a raised floor (onLevel(), raised.js).
    if (item.raised) for (const s of out.slice(first)) s.o = [s.o[0], s.o[1], s.o[2] + item.raised * M]
  }
  return out
}

/**
 * Which side of a thing with screens on two sides looks at `eye` ([x, y, z] in metres): the key of its
 * screen, null for any other thing. A tap on its body means that one, not always its front.
 */
export function sideSeen(slots, item, eye) {
  const own = slots.filter(s => s.item === item)
  const ahead = s => s.n.reduce((d, v, i) => d + v * (eye[i] - s.o[i]), 0)
  if (!own.some(s => s.n.reduce((d, v, i) => d + v * own[0].n[i], 0) < 0)) return null
  return own.reduce((a, b) => (ahead(b) > ahead(a) ? b : a)).key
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
