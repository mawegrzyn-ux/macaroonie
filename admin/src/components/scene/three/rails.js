// Balustrades in 3D (docs/RESTAURANT_SCENE.md 31): one way to draw them, for stairs,
// for the hole they come up through, for any other hole in a floor and for one that
// stands on its own. Which sides have one and where it runs is shared/scene/rails.js's.

import * as THREE from 'three'
import { BLACK, METAL } from './palette.js'

export const GUARD = 1.1
const PANE = ['glass', 0xbfd8e0]
const SOLID = ['satin', 0xe9e3d6]

/** A bar from one point to another, each [x, y, z]. */
export function bar(t, p, q, wide, high, look) {
  const [dx, dy, dz] = q.map((v, i) => v - p[i])
  const m = t.box(Math.hypot(dx, dy, dz), high, wide, look, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, 0)
  if (m) { m.rotation.order = 'YZX'; m.rotation.y = -Math.atan2(dz, dx); m.rotation.z = Math.atan2(dy, Math.hypot(dx, dz)) }
  return m
}
/** An upright board between two points of the floor or of a slope, its ends upright too. */
function pane(t, p, q, low, high, thick, [finish, tint]) {
  const long = Math.hypot(q[0] - p[0], q[2] - p[2])
  const up = q[1] - p[1]
  const g = new THREE.ExtrudeGeometry(new THREE.Shape([[0, low], [long, up + low], [long, up + high], [0, high]].map(v => new THREE.Vector2(...v))), { depth: thick, bevelEnabled: false })
  g.translate(0, 0, -thick / 2)
  g.rotateY(-Math.atan2(q[2] - p[2], q[0] - p[0]))
  t.mesh(g, finish, tint, ...p)
}

/** What one of a thing is made of: its parts in the colours picked for them, else `as` ({ rail, post }). */
export function madeFrom(t, design, as = {}) {
  return { design, rail: t.look('rail', as.rail || BLACK), post: t.look('posts', as.post || METAL), panel: t.look('panel', design === 'panel' ? SOLID : PANE) }
}

/**
 * One along `path`, points [x, y, z] on the floor or up a slope: `high` from there to the top of its rail, `foot` how far
 * off it what is between the posts begins.
 */
export function railing(t, path, { design, rail, post, panel, high = GUARD, foot = 0.08 }) {
  const parts = path.slice(1).map((q, i) => ({ p: path[i], q, long: Math.hypot(q[0] - path[i][0], q[2] - path[i][2]) })).filter(s => s.long > 0.001)
  const long = parts.reduce((n, s) => n + s.long, 0)
  if (long < 0.05 || high < 0.1) return
  const bends = parts.length > 2
  const closed = bends && Math.hypot(...path[0].map((v, k) => v - path.at(-1)[k])) < 0.01
  const at = d => {
    let left = d
    const s = parts.find((x, i) => { if (left <= x.long + 1e-9 || i === parts.length - 1) return true; left -= x.long; return false })
    return s.p.map((v, k) => v + (s.q[k] - v) * Math.min(1, left / s.long))
  }
  /** All along it, so high. Round a bend a pipe, else square. */
  const along = (up, wide, tall, look) => {
    if (bends) t.pipe(path.map(([x, y, z]) => [x, y + up, z]), Math.max(wide, tall) / 2, look, path.length * 3)
    else for (const { p, q } of parts) bar(t, [p[0], p[1] + up, p[2]], [q[0], q[1] + up, q[2]], wide, tall, look)
  }
  const uprights = (apart, size, low, top, look) => {
    const n = Math.max(1, Math.round(long / apart))
    for (let i = 0; i < n + (closed ? 0 : 1); i += 1) { const [x, y, z] = at(long * i / n); t.box(size, top - low, size, look, x, y + (low + top) / 2, z, 0) }
  }
  const top = high - 0.025
  if (design === 'posts') {
    along(top, 0.045, 0.05, rail)
    uprights(0.42, 0.022, 0, high - 0.05, post)
  } else if (design === 'bars') {
    along(top, 0.045, 0.05, rail)
    along(foot + 0.015, 0.03, 0.03, post)
    uprights(1.5, 0.04, 0, high - 0.05, post)
    uprights(0.11, 0.014, foot + 0.03, high - 0.05, post)
  } else if (design === 'rails') {
    along(top, 0.045, 0.05, rail)
    uprights(1.1, 0.04, 0, high - 0.05, post)
    const n = Math.max(1, Math.round((high - 0.05 - foot) / 0.17))
    for (let i = 0; i < n; i += 1) along(foot + (high - 0.05 - foot) * (i + 0.3) / n, 0.014, 0.014, post)
  } else if (design === 'panel') {
    for (const { p, q } of parts) pane(t, p, q, 0, high - 0.03, 0.05, panel)
    along(high - 0.015, 0.08, 0.03, rail)
  } else {
    along(high - 0.02, 0.05, 0.04, rail)
    for (const { p, q } of parts) pane(t, p, q, foot, high - 0.05, 0.012, panel)
    uprights(1.1, 0.035, 0, high - 0.04, post)
  }
}

/** The piece of a path that climbs all the way which is between two heights; null for none. */
export function between(path, low, high) {
  const out = []
  path.forEach((p, i) => {
    const q = path[i - 1]
    if (q) for (const cut of [low, high]) if ((q[1] - cut) * (p[1] - cut) < 0) { const k = (cut - q[1]) / (p[1] - q[1]); out.push(q.map((v, n) => v + (p[n] - v) * k)) }
    if (p[1] >= low - 1e-6 && p[1] <= high + 1e-6) out.push(p)
  })
  return out.length > 1 && out.at(-1)[1] - out[0][1] > 0.15 ? out : null
}
