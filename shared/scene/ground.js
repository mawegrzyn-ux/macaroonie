// What is under the feet of someone who walks about inside the picture
// (docs/RESTAURANT_SCENE.md 11 and 12): the floors, the steps of stairs and the
// slope of escalators, so that they are carried from one level to the next.

import { doorstepsOf, holesOf, onLevel } from './floor.js'
import { inside } from './shape.js'
import { isWay, placer, shapeOf, riseOf } from './ways.js'
import { upOf } from './levels.js'
import { footprintOf, frameOf } from './frame.js'
import { isPlatform, raisedAt } from './raised.js'

const STEP = 0.45 // the highest someone goes up without noticing

/** makeGround(plan)(x, y, feet): how high the floor there is, in metres, for someone whose feet are at `feet`; null over nothing. `.beside(x, y, feet, head)`: stairs or an escalator are there, too high to step on and too low to go under. */
export function makeGround(plan) {
  const levels = (plan.levels || []).map(l => {
    const at = onLevel(plan, l.id)
    const lifts = at.items.filter(i => i.kind === 'lift' && i.part === 'stop').map(footprintOf)
    return { up: l.up / 1000, rooms: [...at.rooms.map(r => r.outline.map(p => p.map(v => v / 1000))), ...doorstepsOf(at)], holes: holesOf(at), lifts, raised: at.items.filter(isPlatform) }
  })
  const slopes = (plan.items || []).filter(isWay).flatMap(item => {
    if (item.kind === 'lift') return []
    const rise = riseOf(plan, item)
    const s = shapeOf(item, rise)
    const base = upOf(plan, item.joins[0]) / 1000
    if (item.kind === 'stairs') { const put = placer(item); return s.treads.map(t => ({ pts: t.pts.map(p => put(p).map(v => v / 1000)), at: () => base + t.u / 1000 })) }
    const f = frameOf(item)
    const [half, flat] = [s.size[1] / 2000, 2.2]
    return [{ pts: footprintOf(item), at: (x, y) => { const d = (x - f.mid[0]) * f.n[0] + (y - f.mid[1]) * f.n[1]; return base + Math.max(0, Math.min(1, (half - flat - d) / (2 * half - 2 * flat))) * rise / 1000 } }]
  })
  const ground = (x, y, feet) => {
    const p = [x, y]
    let best = null
    const say = h => { if (h <= feet + STEP && (best == null || h > best)) best = h }
    // A lift's shaft is a hole, but its stops can be stood on: the cabin comes.
    for (const l of levels) if (l.up <= feet + STEP && l.rooms.some(r => inside(r, p)) && (!l.holes.some(h => inside(h, p)) || l.lifts.some(h => inside(h, p)))) { say(l.up); if (l.raised.length) say(l.up + raisedAt(l.raised, p)) }
    for (const s of slopes) if (inside(s.pts, p)) say(s.at(x, y))
    return best
  }
  ground.beside = (x, y, feet, head) => slopes.some(s => inside(s.pts, [x, y]) && s.at(x, y) > feet + STEP + 1e-6 && s.at(x, y) < feet + head)
  return ground
}
