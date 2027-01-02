// One level of a floor plan as it is drawn and walked on (docs/RESTAURANT_SCENE.md
// 12): its rooms, walls and things, the ways that come through it, the holes in
// its floor, and its walls with the doors and windows taken out.

import { footprintOf, frameOf } from './frame.js'
import { groundOf, levelOf } from './levels.js'
import { withRaised } from './raised.js'
import { far } from './shape.js'
import { spans, wayAt } from './ways.js'

/** What makes a hole in the wall it is on, and which of those people walk through. */
export const CUTS = new Set(['doorway', 'plainDoor', 'slidingDoors', 'glassDoor', 'swingDoor', 'stripCurtain', 'rollerShutter', 'window', 'shopFront', 'hatch'])
export const PASSES = new Set(['doorway', 'plainDoor', 'slidingDoors', 'glassDoor', 'swingDoor', 'stripCurtain', 'rollerShutter'])

/** A plan of one level only. `high` is its height in metres. What stands on a raised floor says how far up (`raised`). A plan with no levels is one already. */
export function onLevel(plan, id = groundOf(plan)) {
  if (!plan.levels) return plan
  const here = list => (list || []).filter(i => i.level === id)
  return {
    ...plan, level: id, high: (levelOf(plan, id)?.high ?? 3000) / 1000,
    rooms: here(plan.rooms), walls: here(plan.walls), looks: here(plan.looks),
    items: withRaised((plan.items || []).flatMap(i => { if (!spans(i)) return i.level === id ? [i] : []; const w = wayAt(plan, i, id); return w ? [w] : [] })),
  }
}

/** The holes in a level's floor (from onLevel()), as outlines in metres. */
export const holesOf = level => (level.items || []).filter(i => i.kind === 'void' || (spans(i) && i.part !== 'foot' && i.under > 0)).map(footprintOf)

/** The floor under each door of a level, from one side of its wall to the other: rooms a wall's thickness apart are joined by it. Outlines in metres. */
export const doorstepsOf = level => (level.items || []).filter(i => PASSES.has(i.kind)).map(i => {
  const f = frameOf(i)
  const [w, d] = [f.size[0] / 2, 0.4]
  return [[-w, d], [w, d], [w, -d], [-w, -d]].map(([a, b]) => [0, 1].map(k => f.mid[k] + f.right[k] * a + f.n[k] * b))
})

/**
 * A wall as the oblongs left of it: [{ from, to, low, high }] in millimetres, along
 * its line and up. `things` are its level's: what cuts it (CUTS) lies along it,
 * near its line.
 */
export function wallPieces(wall, things) {
  const [a, b] = wall.line
  const long = far(a, b)
  if (long < 1) return []
  const e = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
  const [low, high] = wall.z || [0, 2600]
  const cuts = []
  for (const i of things || []) {
    if (!CUTS.has(i.kind)) continue
    const f = frameOf(i)
    if (Math.abs(f.n[0] * e[1] - f.n[1] * e[0]) < 0.97) continue
    const d = [f.mid[0] * 1000 - a[0], f.mid[1] * 1000 - a[1]]
    if (Math.abs(d[0] * e[1] - d[1] * e[0]) > (wall.thick || 100) + f.size[1] * 500 + 150) continue
    const mid = d[0] * e[0] + d[1] * e[1]
    const [from, to] = [Math.max(0, mid - f.size[0] * 500), Math.min(long, mid + f.size[0] * 500)]
    const [z1, z2] = i.z || [0, 2100]
    if (to - from > 1 && z1 < high && z2 > low) cuts.push({ from, to, low: z1, high: z2 })
  }
  if (!cuts.length) return high > low ? [{ from: 0, to: long, low, high }] : []
  const at = [...new Set([0, long, ...cuts.flatMap(c => [c.from, c.to])])].sort((p, q) => p - q)
  const out = []
  for (let k = 1; k < at.length; k += 1) {
    const [from, to] = [at[k - 1], at[k]]
    let up = low
    for (const c of cuts.filter(x => x.from < to - 0.5 && x.to > from + 0.5).sort((p, q) => p.low - q.low)) {
      if (c.low - up > 1) out.push({ from, to, low: up, high: c.low })
      up = Math.max(up, c.high)
    }
    if (high - up > 1) out.push({ from, to, low: up, high })
  }
  return out
}
