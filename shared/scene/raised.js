// Raised floors (docs/RESTAURANT_SCENE.md 31): a piece of a level's floor a step
// or a few higher than the rest, for a platform with tables on it or a counter on
// a step. It is a thing on the plan (kind 'platform'): its size is all it takes up,
// its steps too, and how high it is its z. People go up at the sides that have
// steps (options.stepsAt) and nowhere else; one that is a single step high is walked
// onto from every side. What stands on it is lifted by it: its own heights stay
// counted from the floor it stands on, and onLevel() says how far that is up
// (`raised`, in millimetres). Plain arithmetic, in metres.

import { isWallPiece } from './piece.js'
import { footprintOf, frameOf } from './frame.js'
import { inside, piecesOf, sidesOf, toLine } from './shape.js'
import { SIDES } from './sizes.js'
import { standsOn } from './things.js'

export const TREAD = 0.28
const MOST = 0.19       // the highest one step is
const SOFT = 0.12       // people go up over this much floor, before the edge and after it
const KEPT = 0.4        // of its top, between steps on both sides of it
const HANGS = 300       // what starts this high doesn't stand on the floor, in millimetres

export const isPlatform = item => item?.kind === 'platform'
/** What shapes a level's floor: a hole in it, or a piece of it that is higher. */
export const shapesFloor = item => item?.kind === 'void' || isPlatform(item)

const known = new WeakMap()
/**
 * A raised floor as it is built: { high, steps (how many), sides (that have steps), mid, tiers }. A tier is how far up one
 * goes with each step, the lowest first: { up, box: [left, back, right, front] in its own frame, pts (on the plan) }.
 */
export function platformOf(item) {
  if (known.has(item)) return known.get(item)
  const f = frameOf(item)
  const [w, d] = f.size
  const high = ((item.z?.[1] ?? 150) - (item.z?.[0] ?? 0)) / 1000
  const steps = Math.max(1, Math.ceil(high / MOST - 0.001))
  const sides = steps === 1 ? SIDES : (item.options?.stepsAt || ['front']).filter(s => SIDES.includes(s))
  const has = s => (steps > 1 && sides.includes(s) ? 1 : 0)
  // Narrower steps on one too small for them.
  const tread = (long, n) => (n ? Math.max(0, Math.min(TREAD, (long - KEPT) / (n * (steps - 1)))) : 0)
  const [across, deep] = [tread(w, has('left') + has('right')), tread(d, has('front') + has('back'))]
  const at = ([a, b]) => [0, 1].map(k => f.mid[k] + f.right[k] * a + f.n[k] * b)
  const tiers = Array.from({ length: steps }, (_, k) => {
    const [l, b, r, t] = [-w / 2 + has('left') * across * k, -d / 2 + has('back') * deep * k, w / 2 - has('right') * across * k, d / 2 - has('front') * deep * k]
    return { up: high * (k + 1) / steps, box: [l, b, r, t], pts: [[l, t], [r, t], [r, b], [l, b]].map(at) }
  })
  const out = { high, steps, sides, mid: f.mid, tiers }
  known.set(item, out)
  return out
}

/** How far a point is into an outline without a hollow: below 0 outside it. */
const into = (pts, p) => { const far = Math.min(...sidesOf(pts).map(s => toLine(p, s).far)); return inside(pts, p) ? far : -far }
/** How much higher than its level the floor is at a point on the plan, in metres. `soft`: as people's feet go, up over a little floor and not at once. Where two lie over one another it is the higher. */
export function raisedAt(items, p, soft = false) {
  let best = 0
  for (const i of items || []) {
    if (!isPlatform(i)) continue
    const { tiers } = platformOf(i)
    let up = 0
    tiers.forEach((t, k) => {
      const part = soft ? Math.max(0, Math.min(1, (into(t.pts, p) + SOFT) / (2 * SOFT))) : inside(t.pts, p) ? 1 : 0
      up += part * (t.up - (tiers[k - 1]?.up || 0))
    })
    best = Math.max(best, up)
  }
  return best
}

/** Whether a raised floor lifts it: what stands on the floor, or on something that does. */
const lifted = item => !shapesFloor(item) && !isWallPiece(item) && !item.joins && (standsOn(item) === 'top' || (!standsOn(item) && (item.z?.[0] ?? 0) < HANGS))
/** How far one thing of a level is lifted, in millimetres, by where its middle is: what stands on a counter goes up with that. */
export function raiseOf(items, item) {
  if (!lifted(item) || !items.some(isPlatform)) return 0
  const { mid } = frameOf(item)
  // One along the edge stands on it.
  if (item.kind === 'balustrade') { const { n, size } = frameOf(item); return Math.round(Math.max(...[-1, 0, 1].map(k => raisedAt(items, mid.map((v, i) => v + n[i] * k * (size[1] / 2 + 0.05))))) * 1000) }
  const under = standsOn(item) === 'top' && items.find(i => i.id !== item.id && i.solid !== false && !i.joins && !standsOn(i) && inside(footprintOf(i), mid))
  return Math.round(raisedAt(items, under ? frameOf(under).mid : mid) * 1000)
}
// The same thing lifted the same way is the same object: what is drawn is built again only when something changed.
const copies = new WeakMap()
const copyAt = (item, raised) => { const was = copies.get(item); if (was?.raised === raised) return was; const made = { ...item, raised }; copies.set(item, made); return made }
/** A level's things, each that stands on a raised floor with how far up that is (`raised`). For what is drawn and walked on: never saved. */
export const withRaised = (items, all = items) => (all.some(isPlatform) ? items.map(i => { const by = raiseOf(all, i); return by ? copyAt(i, by) : i }) : items)

/**
 * The upright faces of a raised floor: [{ a, b (on the plan), low, high, step, side, tier }], `step` where people go up.
 * None in a hole, and none where another raised floor beside it is as high. `holes`: outlines (holesOf()).
 */
export function facesOf(items, item, holes = []) {
  const { tiers, sides } = platformOf(item)
  const others = items.filter(i => isPlatform(i) && i.id !== item.id)
  const lines = [...others.flatMap(o => platformOf(o).tiers.map(t => t.pts)), ...holes]
  return tiers.flatMap((t, k) => sidesOf(t.pts).flatMap(([a, b], s) => {
    const side = SIDES[s]
    const [low, high] = [k ? tiers[k - 1].up : 0, t.up]
    const long = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (long < 0.01) return []
    const out = [(a[1] - b[1]) / long, (b[0] - a[0]) / long]
    const sign = inside(t.pts, [(a[0] + b[0]) / 2 + out[0] * 0.01, (a[1] + b[1]) / 2 + out[1] * 0.01]) ? -1 : 1
    const beside = p => [p[0] + out[0] * sign * 0.03, p[1] + out[1] * sign * 0.03]
    return piecesOf(a, b, lines, p => !holes.some(h => inside(h, beside(p))) && raisedAt(others, beside(p)) < high - 0.01)
      .map(([p, q]) => ({ a: p, b: q, low, high, step: sides.includes(side), side, tier: k }))
  }))
}
/** Where nobody can get onto a raised floor of a level: its sides without steps, as [{ pts: [a, b], low, high }]. */
export const edgesUp = items => items.filter(isPlatform).flatMap(i => facesOf(items, i).filter(f => !f.step).map(f => ({ pts: [f.a, f.b], low: f.low, high: f.high })))
