// What joins the levels of a floor plan, in 3D (docs/RESTAURANT_SCENE.md 12):
// stairs, escalators, lifts, food lifts, openings in a floor, and the doors and windows in a
// wall. Their shapes are shared/scene/ways.js's; here they are only drawn, by the
// tools the other things use (kinds.js). What moves is told where it is by
// house.js at each picture: `t.moves` holds a function of rides.js's state.

import * as THREE from 'three'
import { cabinOf, hoistOf, shapeOf, sillOf } from '@shared/scene/ways.js'
import { sidesOf, toLine } from '@shared/scene/shape.js'
import { BLACK, DARK, FOOD, METAL, STEEL, glow } from './palette.js'

const M = 0.001
const [RAIL, GUARD] = [0.95, 1.1]
const PEEK = 1.3 // metres of stairs seen through the hole they come up by

/** A bar from one point to another, each [x, y, z]. */
function bar(t, p, q, wide, high, look) {
  const [dx, dy, dz] = q.map((v, i) => v - p[i])
  const m = t.box(Math.hypot(dx, dy, dz), high, wide, look, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, 0)
  if (m) { m.rotation.order = 'YZX'; m.rotation.y = -Math.atan2(dz, dx); m.rotation.z = Math.atan2(dy, Math.hypot(dx, dz)) }
  return m
}
/** An outline [[x, z]] as a flat slab with its top at `up`. */
function slab(t, pts, up, thick, [finish, tint]) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: thick, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  t.mesh(g, finish, tint, 0, up - thick, 0)
}
/** A rail round an opening, along one side. */
export function guard(t, [ax, az], [bx, bz], y = t.z1) {
  const long = Math.hypot(bx - ax, bz - az)
  if (long < 0.12) return
  bar(t, [ax, y + GUARD, az], [bx, y + GUARD, bz], 0.05, 0.04, BLACK)
  bar(t, [ax, y + GUARD / 2 + 0.03, az], [bx, y + GUARD / 2 + 0.03, bz], 0.012, GUARD - 0.16, ['glass', 0xbfd8e0])
  const n = Math.max(1, Math.round(long / 1.1))
  for (let i = 0; i <= n; i += 1) t.box(0.035, GUARD, 0.035, METAL, ax + (bx - ax) * i / n, y + GUARD / 2, az + (bz - az) * i / n, 0)
}
/** The rail round the hole a way comes up through, open where people step off. */
function round(t, shape, half) {
  const [w, d] = [t.W / 2, t.D / 2]
  const mouth = t.item.under === t.item.rise ? shape.head : null
  for (const [a, b] of sidesOf([[-w, -d], [w, -d], [w, d], [-w, d]])) {
    const out = [(a[0] + b[0]) / 2 / w, (a[1] + b[1]) / 2 / d]
    if (!mouth || out[0] * mouth.out[0] + out[1] * mouth.out[1] < 0.7) { guard(t, a, b); continue }
    const [dx, dz] = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])]
    const at = mouth.at.map(v => v * M)
    const along = [at[0] * Math.abs(dx) + a[0] * (1 - Math.abs(dx)), at[1] * Math.abs(dz) + a[1] * (1 - Math.abs(dz))]
    guard(t, a, [along[0] - dx * half, along[1] - dz * half])
    guard(t, [along[0] + dx * half, along[1] + dz * half], b)
  }
}

/** Steps between two heights, moved up by `shift`: all of them at the foot, the last few seen from above. */
function steps(t, s, [low, high], shift) {
  const [tread, trim] = [t.look('steps', ['wood'], 'metal'), t.look('sides', ['darkWood'], 'metal')]
  const shown = u => u >= low - 0.01 && u <= high + 0.01
  for (const { pts, u, flat, edge } of s.treads) {
    const up = u * M
    if (!shown(up)) continue
    const p = pts.map(q => q.map(v => v * M))
    slab(t, p, up + shift, flat ? 0.14 : 0.045, tread)
    // The upright under its front edge.
    const [a, b] = p
    if (!flat && !edge && !s.spiral) bar(t, [a[0], up + shift - s.riser * M / 2 - 0.02, a[1]], [b[0], up + shift - s.riser * M / 2 - 0.02, b[1]], 0.02, s.riser * M, trim)
    if (flat) for (const [c, d] of sidesOf(p)) {
      if (s.rails.some(r => [r.a, r.b].some(e => toLine([e[0] * M, e[1] * M], [c, d]).far < 0.05))) continue
      bar(t, [c[0], up + shift + RAIL, c[1]], [d[0], up + shift + RAIL, d[1]], 0.04, 0.05, trim)
      const n = Math.max(1, Math.round(Math.hypot(d[0] - c[0], d[1] - c[1]) / 0.5))
      for (let i = 0; i <= n; i += 1) t.box(0.025, RAIL, 0.025, BLACK, c[0] + (d[0] - c[0]) * i / n, up + shift + RAIL / 2, c[1] + (d[1] - c[1]) * i / n, 0)
    }
  }
  if (s.spiral) {
    const { R, step, n } = s.spiral
    const top = Math.min(high, s.treads.at(-1).u * M + 1)
    const from = Math.max(0, low)
    t.can(0.055, 0.055, top - from + (high > top ? 0.1 : 0), METAL, 0, (top + from) / 2 + shift, 0, 16)
    const spots = Array.from({ length: n + 1 }, (_, i) => [Math.sin(i * step) * (R * M - 0.03), i * s.riser * M, Math.cos(i * step) * (R * M - 0.03)]).filter(p => shown(p[1]))
    if (spots.length > 2) t.pipe(spots.map(([x, y, z]) => [x, y + RAIL + shift, z]), 0.024, trim, spots.length * 3)
    for (const [x, y, z] of spots) t.box(0.02, RAIL, 0.02, BLACK, x, y + RAIL / 2 + shift, z, 0)
    return
  }
  const wide = t.item.options?.wide || 1200
  for (const { a, b } of s.rails) {
    const cut = u => Math.max(low, Math.min(high, u * M))
    const [u1, u2] = [cut(a[2]), cut(b[2])]
    if (u2 - u1 < 0.15) continue
    const at = u => { const k = (u - a[2] * M) / ((b[2] - a[2]) * M); return [(a[0] + (b[0] - a[0]) * k) * M, (a[1] + (b[1] - a[1]) * k) * M] }
    const [p, q] = [at(u1), at(u2)]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    const side = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l].map(v => v * (wide / 2 - 25) * M)
    for (const k of [-1, 1]) {
      const [x1, z1, x2, z2] = [p[0] + side[0] * k, p[1] + side[1] * k, q[0] + side[0] * k, q[1] + side[1] * k]
      bar(t, [x1, u1 + shift + 0.02, z1], [x2, u2 + shift + 0.02, z2], 0.04, 0.24, trim)
      bar(t, [x1, u1 + shift + RAIL + 0.08, z1], [x2, u2 + shift + RAIL + 0.08, z2], 0.045, 0.05, trim)
      const n = Math.max(1, Math.round(Math.hypot(x2 - x1, z2 - z1) / 0.42))
      for (let i = 0; i <= n; i += 1) t.box(0.022, RAIL, 0.022, BLACK, x1 + (x2 - x1) * i / n, u1 + (u2 - u1) * i / n + shift + RAIL / 2 + 0.06, z1 + (z2 - z1) * i / n, 0)
    }
  }
}

function stairs(t) {
  const s = shapeOf(t.item, t.item.rise)
  const [top, under] = [t.item.rise * M, t.item.under * M]
  if (t.item.part === 'foot') { steps(t, s, [0, top], 0); return }
  round(t, s, (s.spiral ? s.spiral.R * 0.55 : (t.item.options?.wide || 1200) / 2) * M)
  t.within('peek', () => steps(t, s, [under - PEEK, under], -under))
}

const BELT = 0.4 // from one of an escalator's steps to the next
function escalator(t) {
  const s = shapeOf(t.item, t.item.rise)
  const [top, under] = [t.item.rise * M, t.item.under * M]
  const deep = s.size[1] * M
  const height = z => { const at = (deep / 2 - 2.2 - z) / (deep - 4.4); return Math.max(0, Math.min(1, at)) * top }
  const draw = (low, shift) => {
    // As far down as it is seen, along its length: +z is the foot.
    const from = low <= 0 ? deep / 2 : deep / 2 - 2.2 - (low / top) * (deep - 4.4)
    const marks = [from, ...(from > deep / 2 - 2.2 ? [deep / 2 - 2.2] : []), 2.2 - deep / 2, -deep / 2]
    const face = (u1, u2, thick, x, look) => {
      const pts = [...marks.map(z => [z, height(z) + u1]), ...[...marks].reverse().map(z => [z, height(z) + u2])]
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), { depth: thick, bevelEnabled: false })
      g.rotateY(-Math.PI / 2)
      t.mesh(g, look[0], look[1], x + thick / 2, shift, 0)
    }
    for (const { a, dir } of s.lanes) {
      const [x, half] = [a * M, s.step * M / 2]
      for (const k of [-1, 1]) {
        face(-0.36, 0.06, 0.2, x + k * (half + 0.12), STEEL)
        face(0.06, 0.88, 0.014, x + k * (half + 0.08), ['glass', 0xc9dde4])
        face(0.88, 0.94, 0.075, x + k * (half + 0.08), BLACK)
      }
      face(-0.36, -0.3, half * 2, x, DARK)
      // The plates people step over at both ends.
      for (const [z, y] of [[deep / 2 - 0.3, 0], [0.3 - deep / 2, top]]) if (y >= low) t.box(half * 2, 0.05, 0.6, METAL, x, y + 0.02 + shift, z, 0)
      t.moves.push(steps3d(t, { x, half, dir, deep, height, low, shift, top }))
    }
  }
  if (t.item.part === 'foot') { draw(-1, 0); return }
  round(t, s, t.W / 2)
  t.within('peek', () => draw(under - PEEK, -under))
}
/** An escalator's steps: one shape repeated, each moved along by how far it has run. */
function steps3d(t, { x, half, dir, deep, height, low, shift, top }) {
  const g = new THREE.BoxGeometry(half * 2 - 0.02, 0.22, BELT - 0.012)
  const n = Math.ceil((deep + top) / BELT)
  const m = t.repeat(g, 'metal', 0x7d848b, n)
  const [place, none] = [new THREE.Matrix4(), new THREE.Matrix4().makeScale(0, 0, 0)]
  // Along the slope steps are further apart on the floor than they are deep, as on a real one they rise.
  const move = states => {
    const run = (states[t.item.id]?.run || 0) * (dir === 'up' ? 1 : -1)
    const count = Math.ceil(deep / BELT)
    for (let i = 0; i < n; i += 1) {
      const z = i < count ? deep / 2 - ((((i * BELT + run) % (count * BELT)) + count * BELT) % (count * BELT)) : -Infinity
      const y = z > -deep / 2 ? height(z) : -Infinity
      m.setMatrixAt(i, y >= low && z < deep / 2 ? place.makeTranslation(x, y - 0.08 + shift, z) : none)
    }
    m.instanceMatrix.needsUpdate = true
  }
  move({})
  return move
}

function lift(t) {
  const { door } = cabinOf(t.item)
  const [w, d, high] = [t.W, t.D, t.z2]
  const [open, tall] = [door * M / 2, Math.min(2.1, high - 0.2)]
  const post = 0.06
  for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(post, high, post, METAL, x * (w - post) / 2, high / 2, z * (d - post) / 2, 0)
  for (const y of [0.05, high - 0.06]) {
    for (const z of [-1, 1]) if (z < 0 || y > 1) t.box(w, 0.1, post, METAL, 0, y, z * (d - post) / 2, 0)
    for (const x of [-1, 1]) t.box(post, 0.1, d, METAL, x * (w - post) / 2, y, 0, 0)
  }
  const pane = ['glass', 0xbcd6df]
  for (const x of [-1, 1]) t.box(0.014, high - 0.16, d - post, pane, x * (w / 2 - 0.02), high / 2, 0, 0)
  t.box(w - post, high - 0.16, 0.014, pane, 0, high / 2, -d / 2 + 0.02, 0)
  if (t.item.part === 'shaft') { t.box(w - post, high - 0.16, 0.014, pane, 0, high / 2, d / 2 - 0.02, 0); return }
  // The front: steel round the door, with the button and the lamp over it.
  const beside = (w - open * 2) / 2
  for (const x of [-1, 1]) t.box(beside, high, 0.05, STEEL, x * (w / 2 - beside / 2), high / 2, d / 2 - 0.025)
  t.box(open * 2, high - tall, 0.05, STEEL, 0, (high + tall) / 2, d / 2 - 0.025)
  t.box(0.09, 0.2, 0.015, DARK, open + Math.min(0.14, beside / 2), 1.1, d / 2 + 0.006, 0)
  t.box(0.035, 0.035, 0.02, glow(0xffd98a), open + Math.min(0.14, beside / 2), 1.13, d / 2 + 0.008, 0)
  t.box(0.24, 0.09, 0.015, glow(0xf2a93b), 0, tall + 0.14, d / 2 + 0.006, 0)
  t.box(open * 2, 0.03, 0.12, METAL, 0, 0.012, d / 2 - 0.06, 0)
  // Two leaves that slide behind the front.
  const leaves = [-1, 1].map(k => ({ k, m: t.apart(() => { t.box(open, tall - 0.02, 0.03, STEEL, 0, tall / 2, 0, 0.004); t.box(0.012, tall - 0.04, 0.034, DARK, -k * (open / 2 - 0.004), tall / 2, 0, 0) }) }))
  t.moves.push(states => { const o = states[t.item.id]?.doors[t.level] || 0; for (const { k, m } of leaves) m.position.set(k * (open / 2 + o * open * 0.94), 0, d / 2 - 0.075) })
  t.moves.at(-1)({})
}

/** The cabin of a lift, standing on its own floor: house.js moves it. */
export function cabin(t) {
  const { wide, deep } = cabinOf(t.item)
  const [x, z] = shapeOf(t.item, t.item.rise).cabin.map(v => v * M)
  const [w, d, high] = [wide * M, deep * M, 2.2]
  t.box(w, 0.07, d, DARK, x, -0.03, z, 0)
  t.box(w, 0.06, d, STEEL, x, high, z, 0)
  t.box(w * 0.7, 0.012, d * 0.6, glow(0xfff1d6), x, high - 0.035, z, 0)
  t.box(w, high, 0.03, STEEL, x, high / 2, z - d / 2 + 0.015, 0)
  for (const k of [-1, 1]) {
    t.box(0.03, 0.9, d, STEEL, x + k * (w / 2 - 0.015), 0.45, z, 0)
    t.box(0.012, high - 0.95, d, ['glass', 0xd2e3e8], x + k * (w / 2 - 0.01), 0.9 + (high - 0.95) / 2, z, 0)
    t.box(0.035, 0.035, d * 0.8, METAL, x + k * (w / 2 - 0.06), 0.95, z, 0)
  }
}

/**
 * A food lift on one level: its shaft, and where it opens a hatch at the height it has there, with
 * a shelf and two doors, one that goes up and one that goes down. They stand open at the lowest
 * floor it serves, where its cabin is.
 */
function foodLift(t) {
  const { wide, deep, high } = hoistOf(t.item)
  const [skin, door] = [t.look('shaft', STEEL), t.look('doors', STEEL)]
  const [w, d, top, thick] = [t.W, t.D, t.z2, 0.03]
  const front = d / 2 - thick / 2
  const side = (x, y1, y2, across) => t.box(across, y2 - y1, thick, skin, x, (y1 + y2) / 2, front, 0)
  t.box(w, top, thick, skin, 0, top / 2, -front, 0)
  for (const k of [-1, 1]) t.box(thick, top, d - thick * 2, skin, k * (w - thick) / 2, top / 2, 0, 0)
  t.box(w - thick * 2, thick, d - thick * 2, skin, 0, top - thick / 2, 0, 0)
  // Where its plates meet, and what it stands on.
  for (let y = 1.2; y < top - 0.2; y += 1.2) if (t.item.part === 'shaft') t.box(w - 0.02, 0.006, 0.004, DARK, 0, y, d / 2 + 0.001, 0)
  const [half, low] = [wide * M / 2, t.item.part === 'shaft' ? top : sillOf(t.item, t.level) * M]
  if (low > 0.06) t.box(w + 0.01, 0.06, d + 0.01, DARK, 0, 0.03, 0, 0) // not across an opening things are rolled into
  if (t.item.part === 'shaft') { side(0, 0, top, w); return }
  const up = Math.min(top - 0.06, low + high * M)
  const beside = w / 2 - half
  if (low > 0.001) side(0, 0, low, w)
  side(0, up, top, w)
  for (const k of [-1, 1]) side(k * (half + beside / 2), low, up, beside)
  // The frame round the hatch, and a shelf to put things down on where nothing is rolled in.
  for (const k of [-1, 1]) t.box(0.03, up - low + 0.06, 0.02, METAL, k * (half + 0.012), (low + up) / 2, d / 2 + 0.008, 0)
  t.box(half * 2 + 0.05, 0.03, 0.02, METAL, 0, up + 0.014, d / 2 + 0.008, 0)
  if (low > 0.3) t.box(half * 2 + 0.1, 0.03, 0.2, METAL, 0, low - 0.015, d / 2 + 0.07)
  else t.box(half * 2, 0.012, 0.1, METAL, 0, low + 0.006, d / 2 - 0.04, 0)
  // Its buttons, one a floor, the one it is at lit.
  const n = t.item.stops.length
  const [px, py] = [half + beside * 0.55, Math.min(up - 0.1, Math.max(low + 0.12, 1.2))]
  const button = Math.min(0.045, 0.3 / n)
  t.box(Math.min(0.06, beside * 0.7), button * n + 0.03, 0.012, DARK, px, py, d / 2 + 0.006, 0)
  for (let i = 0; i < n; i += 1) t.box(0.02, 0.02, 0.012, i ? METAL : glow(0xffb84a), px, py + (i - (n - 1) / 2) * button, d / 2 + 0.012, 0)
  if (t.item.under > 0) {
    const tall = (up - low) / 2
    for (const k of [0, 1]) {
      t.box(half * 2, tall - 0.004, 0.02, door, 0, low + tall * (k + 0.5), d / 2 - 0.02, 0)
      t.box(Math.min(0.3, half), 0.02, 0.025, METAL, 0, low + tall + (k ? 0.05 : -0.05), d / 2 + 0.002, 0)
    }
    return
  }
  // Open: the edges of its doors above and under the hatch, and the cabin with what waits in it.
  for (const y of [up - 0.015, low + 0.012]) t.box(half * 2, 0.024, 0.02, door, 0, y, d / 2 - 0.02, 0)
  const back = d / 2 - 0.05 - deep * M
  const middle = d / 2 - 0.05 - deep * M / 2
  t.box(half * 2, up - low, 0.02, STEEL, 0, (low + up) / 2, back, 0)
  for (const k of [-1, 1]) t.box(0.02, up - low, deep * M, STEEL, k * (half - 0.01), (low + up) / 2, middle, 0)
  t.box(half * 2, 0.02, deep * M, STEEL, 0, low + 0.01, middle, 0)
  t.box(half * 1.2, 0.012, deep * M * 0.5, glow(0xfff1d6), 0, up - 0.008, middle, 0)
  const shelf = up - low > 0.55 ? low + (up - low) * 0.5 : null
  if (shelf) t.box(half * 2 - 0.04, 0.015, deep * M - 0.06, METAL, 0, shelf, middle, 0)
  for (const [y, spots] of [...(low > 0.3 ? [[low + 0.02, [-0.5, 0.5]]] : []), ...(shelf ? [[shelf + 0.008, [0]]] : [])]) {
    for (const x of spots) {
      const r = Math.min(0.13, half * 0.42, deep * M * 0.35)
      t.can(r, r * 0.66, 0.018, ['gloss', 0xf4f1ea], x * half, y + 0.012, middle + 0.05, 24)
      for (let i = 0; i < 6; i += 1) t.crumb(r * 0.26, ['food', FOOD[(i + (x ? 1 : 3)) % FOOD.length]], x * half + Math.sin(i * 1.9) * r * 0.42, y + 0.04, middle + 0.05 + Math.cos(i * 1.9) * r * 0.42)
    }
  }
}

/** A frame in a hole in a wall, as deep as the wall. */
export function frame(t, sill, look = ['darkWood']) {
  const deep = Math.max(t.D, 0.1) + 0.05
  const bit = 0.06
  for (const k of [-1, 1]) t.box(bit, t.H, deep, look, k * (t.W - bit) / 2, (t.z1 + t.z2) / 2, 0, 0.006)
  t.box(t.W, bit, deep, look, 0, t.z2 - bit / 2, 0, 0.006)
  if (sill) t.box(t.W + 0.06, 0.04, deep + sill, look, 0, t.z1 + 0.01, 0, 0.006)
}

export const CLIMBING = {
  stairs, escalator, lift, foodLift,
  void(t) { for (const [a, b] of sidesOf([[-t.W / 2, -t.D / 2], [t.W / 2, -t.D / 2], [t.W / 2, t.D / 2], [-t.W / 2, t.D / 2]])) guard(t, a, b) },
  doorway(t) { frame(t, 0) },
  hatch(t) { frame(t, 0.22, METAL) },
  window(t) {
    frame(t, 0.08)
    t.box(t.W - 0.1, t.H - 0.08, 0.012, ['glass', 0xc4dbe4], 0, (t.z1 + t.z2) / 2, 0, 0)
    const n = Math.max(1, Math.round(t.W / 0.9))
    for (let i = 1; i < n; i += 1) t.box(0.04, t.H, 0.05, ['darkWood'], -t.W / 2 + i * t.W / n, (t.z1 + t.z2) / 2, 0, 0)
  },
  roundColumn(t) { t.can(t.W / 2, t.W / 2, t.H, ['matte', 0xd9c7a6], 0, (t.z1 + t.z2) / 2, 0, 28) },
}
