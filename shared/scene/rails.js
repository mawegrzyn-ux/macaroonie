// Balustrades (docs/RESTAURANT_SCENE.md 31): which sides of stairs and of a hole in
// a floor have one, and where it runs. How one looks is three/climbing.js's. The
// sides of stairs are as one goes up them, those of a hole as someone in front of
// the thing sees it (SIDES, sizes.js). Plain arithmetic.

import { doorstepsOf, holesOf, wallPieces } from './floor.js'
import { degreesOf, footprintOf, frameOf } from './frame.js'
import { raisedAt } from './raised.js'
import { along, far, inside, piecesOf, sidesOf, toLine } from './shape.js'
import { SIDES } from './sizes.js'
import { shapeOf, stairsOf } from './ways.js'

const INSET = 25 // from the side of the steps to the middle of it, in millimetres
const BESIDE = 0.06 // metres outside a hole where someone would stand
const AT_WALL = 0.1 // a side this near the face of a wall is against it

/** Whether stairs have one on their `side` ('left' or 'right'), going up. */
export const hasRail = (item, side) => !item.options?.handrail || item.options.handrail === side
/** Which side of a spiral its one is on: its middle is the other. */
export const outerSide = item => (stairsOf(item).turn === 'left' ? 'right' : 'left')

const ON_PLAN = ['bottom', 'right', 'top', 'left']
/** Which of its sides are at the 'top', 'right', 'bottom' and 'left' of the plan, as it is turned (the nearest quarter). */
export const planSides = item => Object.fromEntries(SIDES.map((side, i) => [ON_PLAN[(i + Math.round(degreesOf(item.faces) / 90) + 8) % 4], side]))

/**
 * The balustrades of stairs in millimetres in their own frame (ways.js): [{ a, b: [along, out, up], side, flat }], one
 * along each side of each flight and round the outer sides of a landing (`flat`). Only of the sides that have one. A
 * spiral's follows its steps and isn't here. `s`: shapeOf()'s.
 */
export function stairRails(item, s) {
  if (s.spiral) return []
  const { shape, wide } = stairsOf(item)
  const out = []
  for (const { a, b } of s.rails) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const right = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l].map(v => v * (wide / 2 - INSET))
    for (const [side, k] of [['left', -1], ['right', 1]]) if (hasRail(item, side)) out.push({ side, a: [a[0] + right[0] * k, a[1] + right[1] * k, a[2]], b: [b[0] + right[0] * k, b[1] + right[1] * k, b[2]] })
  }
  const [first] = s.rails
  for (const { pts, u } of s.treads.filter(t => t.flat)) {
    const mid = [0, 1].map(k => pts.reduce((n, p) => n + p[k], 0) / pts.length)
    for (const [c, d] of sidesOf(pts)) {
      // Not where a flight comes up to it or goes on from it.
      if (s.rails.some(r => [r.a, r.b].some(e => toLine(e, [c, d]).far < 50))) continue
      const m = along(c, d, 0.5)
      // Where it turns all that is left is round the outside.
      const right = -(first.b[1] - first.a[1]) * (m[0] - mid[0]) + (first.b[0] - first.a[0]) * (m[1] - mid[1]) > 0
      const side = shape === 'landing' ? (right ? 'right' : 'left') : outerSide(item)
      if (!hasRail(item, side)) continue
      const by = INSET / (far(m, mid) || 1)
      const [x, y] = [0, 1].map(k => (mid[k] - m[k]) * by)
      out.push({ side, flat: true, a: [c[0] + x, c[1] + y, u], b: [d[0] + x, d[1] + y, u] })
    }
  }
  return out
}

/**
 * The balustrade round a hole in a level's floor (onLevel()), as lines in metres in the thing's own frame: [{ path: [[along,
 * out]...], side, up }], `up` over the level's floor where that is a raised one. None on a side that is left open
 * (options.open), where people step off stairs or an escalator, against a wall, over the edge of the floor, and where
 * another hole goes on from it: two that touch are one.
 */
export function holeRails(level, item) {
  const open = item.options?.open || []
  const f = frameOf(item)
  const own = ([x, y]) => [(x - f.mid[0]) * f.right[0] + (y - f.mid[1]) * f.right[1], (x - f.mid[0]) * f.n[0] + (y - f.mid[1]) * f.n[1]]
  const on = ([a, d]) => [0, 1].map(k => f.mid[k] + f.right[k] * a + f.n[k] * d)
  const [w, d] = f.size.map(v => v / 2)
  const pts = item.kind === 'void' ? footprintOf(item).map(own) : [[-w, d], [w, d], [w, -d], [-w, -d]]
  const others = holesOf({ items: level.items.filter(i => i.id !== item.id) })
  const floor = [...(level.rooms || []).map(r => r.outline.map(p => p.map(v => v / 1000))), ...doorstepsOf(level)]
  const walls = (level.walls || []).flatMap(wall => { const long = far(...wall.line); return wallPieces(wall, level.items).filter(p => p.low <= 300 && p.high >= 900).map(p => ({ line: [p.from, p.to].map(v => along(...wall.line, v / long).map(c => c / 1000)), near: (wall.thick || 100) / 2000 + AT_WALL })) })
  // Where people step off: as wide as the steps are.
  const mouth = item.joins && item.under === item.rise ? shapeOf(item, item.rise).head : null
  const half = mouth && (item.kind === 'escalator' ? f.size[0] / 2 : item.options?.shape === 'spiral' ? stairsOf(item).wide * 0.55 / 1000 : stairsOf(item).wide / 2000)
  const out = []
  for (const [a, b] of sidesOf(pts)) {
    const m = along(a, b, 0.5)
    const way = Math.abs(m[0] / w) > Math.abs(m[1] / d) ? [Math.sign(m[0]), 0] : [0, Math.sign(m[1])]
    const side = SIDES[way[1] > 0 ? 0 : way[0] > 0 ? 1 : way[1] < 0 ? 2 : 3]
    if (open.includes(side)) continue
    const long = far(a, b) || 1
    let n = [(a[1] - b[1]) / long, (b[0] - a[0]) / long]
    if (n[0] * m[0] + n[1] * m[1] < 0) n = n.map(v => -v)
    const off = mouth && n[0] * mouth.out[0] + n[1] * mouth.out[1] > 0.7
    const gap = off && [-half, half].map(v => [0, 1].map(k => mouth.at[k] / 1000 * Math.abs(n[1 - k]) + a[k] * Math.abs(n[k]) + Math.abs(n[1 - k]) * v))
    const stands = p => on([p[0] + n[0] * BESIDE, p[1] + n[1] * BESIDE])
    const pieces = piecesOf(a, b, [...others.map(h => h.map(own)), ...floor.map(h => h.map(own)), ...walls.map(l => l.line.map(own)), ...(gap ? [gap] : [])], p => {
      if (gap && toLine(p, gap).far < 1e-6) return false
      const q = stands(p)
      return !others.some(h => inside(h, q)) && (!level.rooms?.length || floor.some(r => inside(r, q))) && !walls.some(l => toLine(on(p), l.line).far < l.near)
    })
    for (const [p, q] of pieces) {
      const up = raisedAt(level.items, stands(along(p, q, 0.5)))
      const last = out.at(-1)
      // Round a round one it goes on from piece to piece.
      if (item.options?.round && last && last.up === up && far(last.path.at(-1), p) < 1e-3) last.path.push(q)
      else if (far(p, q) >= 0.12 || item.options?.round) out.push({ side, up, path: [p, q] })
    }
  }
  // And closes on itself.
  const [first, last] = [out[0], out.at(-1)]
  if (item.options?.round && out.length > 1 && last.up === first.up && far(last.path.at(-1), first.path[0]) < 1e-3) { first.path.unshift(...last.path.slice(0, -1)); out.pop() }
  return out
}
