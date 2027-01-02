// A piece of wall with a shape of its own (shared/scene/piece.js, docs/RESTAURANT_SCENE.md 33), drawn as the walls of room.js are:
// the same finishes laid at the same size from the floor up, a band, a foot, glass between bars, and cut low
// where it would hide the room. It is a thing on the plan, but one of the room's `walls` to whoever draws it.

import * as THREE from 'three'
import { TRIMS, layersOf } from '@shared/scene/finishes.js'
import { frameOf } from '@shared/scene/frame.js'
import { fromFront, pointsOf, standsAt } from '@shared/scene/piece.js'
import { far, half, inside, sidesOf, toLine, triangles } from '@shared/scene/shape.js'
import { CUT, bake, block, footing, layLook, mesh, plank, scaleUv, standing } from './room.js'

const BAR = 0.05     // a bar of a glass one
const AGAINST = 0.15 // metres from a side of the room: it is against that wall

/** Flat faces as one shape: [{ pts: [[x, y, z]], n: the way it looks, uv: [[along, up]] in metres }], each without a hollow. */
function shapeOf(faces) {
  const [at, uv, normal] = [[], [], []]
  for (const { pts, n, uv: on } of faces) {
    const [a, b, c] = pts
    const [u, v] = [b.map((x, i) => x - a[i]), c.map((x, i) => x - a[i])]
    const ahead = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] > 0
    for (let i = 1; i < pts.length - 1; i += 1) for (const k of ahead ? [0, i, i + 1] : [0, i + 1, i]) { at.push(...pts[k]); uv.push(...on[k]); normal.push(...n) }
  }
  const g = new THREE.BufferGeometry()
  for (const [name, list, size] of [['position', at, 3], ['normal', normal, 3], ['uv', uv, 2]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size))
  return g
}
/** What of a shape is between two heights, as pieces without a hollow. */
const between = (tris, low, high) => tris.flatMap(t => { const a = half(t, [0, low], [1, low], 1); const b = a && half(a, [0, high], [1, high], -1); return b ? [b] : [] })
/** What of a side is between two heights; one that is level belongs to the heights it is the foot of, or to the last. */
function sideIn([p, q], low, high, last) {
  if (Math.abs(p[1] - q[1]) < 1e-6) return p[1] >= low - 1e-6 && (p[1] < high - 1e-6 || (last && p[1] < high + 1e-6)) ? [p, q] : null
  const at = y => Math.max(0, Math.min(1, (y - p[1]) / (q[1] - p[1])))
  const [a, b] = [at(low), at(high)].sort((x, y) => x - y)
  return b - a < 1e-6 ? null : [a, b].map(t => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
}
const outOf = ([p, q]) => { const l = far(p, q) || 1; return [(q[1] - p[1]) / l, (p[0] - q[0]) / l] }

/** Drawn from its front: the faces of it between two heights, `from` being where its finish starts. */
function upright(pts, tris, D, [low, high], from = 0, last = true) {
  const left = Math.min(...pts.map(p => p[0]))
  return [
    ...between(tris, low, high).flatMap(t => [1, -1].map(s => ({ pts: t.map(([x, y]) => [x, y, s * D / 2]), n: [0, 0, s], uv: t.map(([x, y]) => [x - left, y - from]) }))),
    ...sidesOf(pts).flatMap(side => {
      const s = sideIn(side, low, high, last)
      if (!s) return []
      const [nx, ny] = outOf(side)
      const four = [[s[0], 1], [s[1], 1], [s[1], -1], [s[0], -1]]
      return [{ pts: four.map(([[x, y], d]) => [x, y, d * D / 2]), n: [nx, ny, 0], uv: four.map(([[x, y], d]) => (Math.abs(nx) > 0.5 ? [(d + 1) * D / 2, y - from] : [x - left, (d + 1) * D / 2])) }]
    }),
  ]
}
/** Drawn from above: its sides between two heights. */
function round(pts, [low, high], from = 0) {
  let run = 0
  return sidesOf(pts).map(s => {
    const [n, l, at] = [outOf(s), far(...s), run]
    run += l
    const four = [[s[0], low, at], [s[1], low, at + l], [s[1], high, at + l], [s[0], high, at]]
    return { pts: four.map(([[x, z], y]) => [x, y, z]), n: [n[0], 0, n[1]], uv: four.map(([, y, u]) => [u, y - from]) }
  })
}
const flat = (tris, y, n) => tris.map(t => ({ pts: t.map(([x, z]) => [x, y, z]), n: [0, n, 0], uv: t }))

/** Which way it looks and whether it stands between the camera and a room: { n, between, always }. */
function placed(item, f, rooms) {
  const roomAt = p => rooms.findIndex(r => inside(r, p))
  if (fromFront(item)) {
    const by = f.size[1] / 2 + 0.1
    const [here, behind] = [1, -1].map(s => roomAt(f.mid.map((v, k) => v + f.n[k] * by * s)))
    return { n: here >= 0 ? f.n : f.n.map(v => -v), between: here >= 0 && behind >= 0, always: here < 0 && behind < 0 }
  }
  const pts = f.outline
  const room = rooms.find(r => pts.some(p => inside(r, p.map((v, k) => v + (f.mid[k] - v) * 0.05))))
  if (!room) return { n: f.n, between: false, always: true }
  // Against an outer wall it goes when that wall does; anywhere else it is as a wall in the room.
  const n = [0, 0]
  for (const s of sidesOf(room)) {
    const on = pts.map(p => toLine(p, s)).filter(l => l.far < AGAINST)
    const l = far(...s) || 1
    if (on.length < 2 || (Math.max(...on.map(o => o.t)) - Math.min(...on.map(o => o.t))) * l < 0.4 * Math.max(...f.size)) continue
    const into = [(s[0][1] - s[1][1]) / l, (s[1][0] - s[0][0]) / l]
    if (roomAt(on[0].near.map((v, k) => v - into[k] * 0.4)) < 0) { n[0] += into[0]; n[1] += into[1] }
  }
  const against = Math.hypot(...n) > 0.1
  return { n: against ? n : f.n, between: !against, always: false }
}

/** One of them: what wallOf() (room.js) gives for a wall, and solid(low, high), its shape to tap, in metres. `rooms`: outlines. */
export function wallPiece(item, mats, rooms) {
  const f = frameOf(item)
  const look = { ...item.options, finish: item.options.finish ?? 'cream' }
  const front = fromFront(item)
  const pts = pointsOf(item).map(p => p.map(v => v / 1000))
  const tris = triangles(pts)
  const [z1, z2] = item.z.map(v => v / 1000)
  const D = f.size[1]
  const stand = standing(item)
  const material = mats.wall(look.finish)
  if (look.band) mats.wall(look.band.finish) // asked for now, also when it is built whole only later
  const { glass } = material.userData
  const way = placed(item, f, rooms)

  /** It up to a height. */
  function build(top) {
    const g = new THREE.Group()
    g.applyMatrix4(stand)
    if (top - z1 < 0.02) return g
    const whole = top >= z2 - 1e-6
    // What of it there is at a height: [from, to] across it.
    const across = y => standsAt(pts.map(([x, h]) => [h, x]), y)
    if (glass) {
      const bar = (w, h, d, x, y, z) => plank(g, mats, TRIMS[look.foot] || { metal: true, colour: 0x4a5057 }, w, h, d, x, y, z)
      if (front) {
        mesh(g, shapeOf(upright(pts, tris, 0, [z1, top]).filter(p => p.n[2] === 1)), material)
        for (const side of sidesOf(pts)) {
          const s = sideIn(side, z1, top, true)
          if (!s) continue
          const m = mesh(g, new THREE.BoxGeometry(far(...s), BAR, D), mats.finish('metal'), TRIMS[look.foot]?.colour ?? 0x4a5057)
          const n = outOf(side)
          m.position.set((s[0][0] + s[1][0]) / 2 - n[0] * BAR / 2, (s[0][1] + s[1][1]) / 2 - n[1] * BAR / 2, 0)
          m.rotation.z = Math.atan2(s[1][1] - s[0][1], s[1][0] - s[0][0])
        }
        if (!whole) for (const [a, b] of across(top - 0.005)) bar(b - a, BAR, D, (a + b) / 2, top - BAR / 2, 0)
      } else {
        mesh(g, shapeOf(round(pts, [z1, top])), material)
        for (const s of sidesOf(pts)) for (const y of [z1 + BAR / 2, top - BAR / 2]) {
          const m = mesh(g, new THREE.BoxGeometry(far(...s), BAR, BAR), mats.finish('metal'), TRIMS[look.foot]?.colour ?? 0x4a5057)
          m.position.set((s[0][0] + s[1][0]) / 2, y, (s[0][1] + s[1][1]) / 2)
          m.rotation.y = -Math.atan2(s[1][1] - s[0][1], s[1][0] - s[0][0])
        }
        pts.forEach(([x, z], i) => { if (pts.length < 9 || i % 2) bar(BAR, top - z1, BAR, x, (z1 + top) / 2, z) })
      }
      return bake(g)
    }
    const layers = layersOf(look, z1 * 1000, top * 1000)
    layers.forEach((l, i) => {
      const of = l.finish === look.finish ? material : mats.wall(l.finish)
      const [low, high, from] = [l.low, l.high, of.userData.look ? l.from : 0].map(v => v / 1000)
      const last = i === layers.length - 1
      const faces = front ? upright(pts, tris, D, [low, high], from, last) : [...round(pts, [low, high], from), ...(last ? flat(tris, high, 1) : []), ...(!i && z1 > 0.01 ? flat(tris, low, -1) : [])]
      if (!faces.length) return
      const shape = shapeOf(faces)
      mesh(g, of.userData.look ? layLook(shape, of.userData) : scaleUv(shape, 1 / of.userData.metres, 1 / of.userData.metres), of)
      const trim = l.band && look.band.trim && look.band.trim !== 'none' && TRIMS[look.band.trim]
      if (trim) for (const y of [look.band.from, look.band.up].map(v => v / 1000)) if (y > z1 + 0.001 && y < top - 0.001) {
        if (front) for (const [a, b] of across(y)) for (const s of [1, -1]) plank(g, mats, trim, b - a, trim.metal ? 0.014 : 0.05, trim.metal ? 0.012 : 0.032, (a + b) / 2, y, s * (D / 2 + 0.012))
        else for (const s of sidesOf(pts)) plank(beside(g, s), mats, trim, far(...s), trim.metal ? 0.014 : 0.05, trim.metal ? 0.012 : 0.032, 0, y, 0.012)
      }
    })
    // A board on top, as along a wall's.
    if (top - z1 > 0.3) {
      if (!front) mesh(g, block(pts, top, top + 0.07, 0.02), mats.finish('darkWood'))
      // Not along its own top: that may meet glass.
      else if (!whole) for (const [a, b] of across(top - 0.005)) plank(g, mats, TRIMS.none, b - a + 0.04, 0.07, D + 0.06, (a + b) / 2, top + 0.035, 0)
    }
    if (z1 < 0.1 && top > 1.8) {
      if (front) {
        const high = x => standsAt(pts, x)[0]?.[1] ?? 0
        for (const [a, b] of sidesOf(pts).filter(s => outOf(s)[1] < -0.999 && s[0][1] < 0.1)) if (far(a, b) > 0.15) for (const by of [1, -1]) footing(g, mats, look, { x: (a[0] + b[0]) / 2, w: far(a, b), low: z1, z: by * D / 2, by, high })
      } else for (const s of sidesOf(pts)) if (far(...s) > 0.06) footing(beside(g, s), mats, look, { x: 0, w: far(...s), low: z1, z: 0, by: 1, high: () => top })
    }
    return bake(g)
  }
  /** A group on one side of one drawn from above, looking out of it. */
  function beside(g, [a, b]) {
    const own = new THREE.Group()
    const n = outOf([a, b])
    own.position.set((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2)
    own.rotation.y = Math.atan2(n[0], n[1])
    g.add(own)
    return own
  }

  const group = new THREE.Group()
  const cut = way.between ? build(Math.min(z2, Math.max(CUT, z1))) : null
  const tall = new THREE.Group()
  if (cut) group.add(cut)
  group.add(tall)
  let made = false
  const out = {
    id: item.id, piece: true, group, n: way.n, mid: f.mid, between: way.between, inner: way.between || way.always, clear: false, whole: !way.between, hangs: () => false,
    tall(on) {
      if (!made && (on || !way.between)) { tall.add(build(z2)); made = true }
      if (!way.between || out.whole === on) return false
      out.whole = on
      cut.visible = !on
      tall.visible = on
      return true
    },
    finish() { out.tall(false); if (way.between) tall.visible = false },
    solid(low, high) {
      if (high - low < 0.01) return null
      const faces = front ? upright(pts, tris, D, [low, high]) : [...round(pts, [low, high]), ...flat(tris, high, 1), ...flat(tris, low, -1)]
      return faces.length ? shapeOf(faces).applyMatrix4(stand) : null
    },
  }
  return out
}
