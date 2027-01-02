// What stops someone who walks about inside the picture (docs/RESTAURANT_SCENE.md 11):
// walls, things, the side of stairs and the edge of a floor. They slide along what
// they walk into, and pass over what their eyes are lifted above. Metres, z up, a height
// counted from the street. The people of the picture walk by a grid of the same solids (walk.js).

import { footprintOf, solidsOf } from './frame.js'
import { onLevel, wallPieces } from './floor.js'
import { edgesUp } from './raised.js'
import { along, inside, sidesOf, toLine } from './shape.js'
import { isWay } from './ways.js'

export const BODY = 0.2 // half a person, kept clear of things
const KNEE = 0.45       // what is lower than this is stepped over
const OVER = 0.1        // of the head, over the eyes
const LIFTED = 1.8      // eyes higher than this over the floor: legs drawn up, so a counter is passed over
const HANGS = 0.4       // and this much of them still hangs below the eyes
const HANGING = 1.2    // what starts this high is walked under, head and all, as the people do
const HEAD = 1.7        // stairs higher than this are walked under
const BIT = 0.05        // so far at a time, so that nothing is passed through

/** What stands on one level (onLevel()), its walls round their doors too: [{ kind, pts, sides, low, high, hangs }] in metres over its floor. */
export const solidsAt = level => [
  ...(level.items || []).filter(i => i.solid !== false).flatMap(i => solidsOf(i).map(s => ({ kind: i.kind, pts: footprintOf(s), z: s.z || [0, 900], up: i.raised }))),
  ...(level.walls || []).flatMap(w => {
    const long = Math.hypot(w.line[1][0] - w.line[0][0], w.line[1][1] - w.line[0][1])
    return wallPieces(w, level.items).map(p => ({ kind: 'wall', pts: [p.from, p.to].map(v => along(...w.line, v / long).map(c => c / 1000)), z: [p.low, p.high] }))
  }),
  // Where nobody gets up onto a raised floor, or down from it.
  ...edgesUp(level.items || []).map(e => ({ kind: 'platform', pts: e.pts, z: [e.low * 1000, e.high * 1000] })),
].map(({ kind, pts, z, up = 0 }) => ({ kind, pts, sides: sidesOf(pts), low: (z[0] + up) / 1000, high: (z[1] + up) / 1000, hangs: z[0] / 1000 >= HANGING }))

/** How far a spot is from a solid: 0 in it. */
export const gapTo = ({ pts, sides }, p) => (pts.length > 2 && inside(pts, p) ? 0 : sides.reduce((least, side) => Math.min(least, toLine(p, side).far), Infinity))

/** `ground`: makeGround()'s. Worked out when it is first walked in. */
export function makeSolid(plan, ground) {
  let all = null
  const solids = () => (all ||= (plan.levels || [{ id: undefined, up: 0 }]).flatMap(l => {
    const at = onLevel(plan, l.id)
    return solidsAt({ ...at, items: at.items.filter(i => !isWay(i)) }).map(s => {
      const [xs, ys] = [0, 1].map(k => s.pts.map(p => p[k]))
      return { ...s, low: s.low + l.up / 1000, high: s.high + l.up / 1000, box: [Math.min(...xs) - BODY, Math.min(...ys) - BODY, Math.max(...xs) + BODY, Math.max(...ys) + BODY] }
    })
  }))
  const ways = (plan.items || []).filter(isWay).map(footprintOf)

  /** What of it they would touch there, their eyes at height z over a floor at `feet`. */
  function touched([x, y], z, feet) {
    const top = z + OVER
    const flies = z - feet > LIFTED
    const low = flies ? z - HANGS : Math.min(feet + KNEE, z - OVER)
    return solids().filter(s => (flies || !s.hangs) && s.low < top && s.high > low && x > s.box[0] && x < s.box[2] && y > s.box[1] && y < s.box[3]
      // Stairs through a hole in the floor are walked, whatever is round it.
      && !(s.kind === 'void' && ways.some(w => inside(w, [x, y]))) && gapTo(s, [x, y]) < BODY)
  }
  /** On foot: the side of stairs, or a floor that ends. */
  const edge = ([x, y], z, feet) => z - feet <= LIFTED && (ground.beside(x, y, feet, HEAD) || (ground(x, y, feet) ?? Math.min(0, feet)) < feet - KNEE - 1e-6)

  const clear = (p, z, feet) => !touched(p, z, feet).length && !edge(p, z, feet)
  return {
    clear,
    /** Where they get to from `p`, a little way [dx, dy] on: all of it, along what is in the way, or nowhere. Out of what they are in already, always. */
    go(p, [dx, dy], z, feet) {
      const free = q => touched(q, z, feet).every(s => { const now = gapTo(s, p); return now === 0 || gapTo(s, q) >= now }) && (!edge(q, z, feet) || edge(p, z, feet))
      const to = [p[0] + dx, p[1] + dy]
      if (free(to)) return to
      const tries = [[dx, 0], [0, dy]]
      const hit = touched(to, z, feet)[0]
      if (hit) {
        const [[ax, ay], [bx, by]] = hit.sides.reduce((a, b) => (toLine(to, b).far < toLine(to, a).far ? b : a))
        const long = Math.hypot(bx - ax, by - ay) || 1
        const [ex, ey] = [(bx - ax) / long, (by - ay) / long]
        const by1 = dx * ex + dy * ey
        tries.unshift([ex * by1, ey * by1])
      }
      for (const [a, b] of tries) if (Math.hypot(a, b) > 1e-4 && free([p[0] + a, p[1] + b])) return [p[0] + a, p[1] + b]
      return p
    },
    bits: long => Math.max(1, Math.ceil(long / BIT)),
    /** The nearest place to stand, within 2 m; the place itself when there is none. */
    near(p, z, feet) {
      if (clear(p, z, feet)) return p
      for (let r = 0.1; r <= 2; r += 0.1) {
        const n = Math.ceil(r * 2 * Math.PI / 0.15)
        for (let i = 0; i < n; i += 1) {
          const q = [p[0] + Math.cos(i / n * 2 * Math.PI) * r, p[1] + Math.sin(i / n * 2 * Math.PI) * r]
          if (clear(q, z, feet) && ground(...q, feet) != null) return q
        }
      }
      return p
    },
  }
}
