// Changing a floor plan (docs/RESTAURANT_SCENE.md 9, the store designer): every
// change gives a new plan and leaves the old one alone, so Undo is a step back.
// Pure arithmetic in the plan's own millimetres, x to the right and y down the
// sheet, so it is tested in Node.
//
//   emptyRoom({ wide, deep, name, shape })   a room with its walls and nothing in it
//   addThing(plan, thing, at, level)   { plan, id }
//   moveTo(plan, id, mid, reach)       its middle there, sticking to what is near;
//                                      { plan, lines } (lines: where it stuck)
//   turnTo(plan, id, degrees), leanTo(plan, id, { lean, tip }), sizeTo(plan, id, { wide, deep, z }), change(plan, id, patch)
//   copyOf(plan, id), without(plan, id)
//   problemsOf(plan)                   [{ id, text }]: worth a look, never a refusal
//                                      (checkPlan() refuses)
//   peopleOn(plan)                     the plan with where people stand worked out,
//                                      while its spots say `auto`
//
// The rooms and walls themselves are changed by rooms.js, the levels by
// levelEdit.js. What is asked of a level (what is near, what is free) is asked
// of onLevel(), never of the whole plan.

import { coldWays } from './cold.js'
import { coldRoomOf, degreesOf, footprintOf, frameOf, leanOf, reachesOf, solidsOf } from './frame.js'
import { CUTS, PASSES, onLevel } from './floor.js'
import { isWallPiece } from './piece.js'
import { GROUND, groundOf, levelOf, nextTo } from './levels.js'
import { MAX_IN_A_ROW } from './plan.js'
import { addRoom, outlineOf, roomProblems } from './rooms.js'
import { along, far, inside, linesCross as sidesCross, sidesOf as cornersSides, toLine } from './shape.js'
import { gatesOf, isHoist, isWay, settleWays, spans, trouble } from './ways.js'
import { cookAt, standAt } from './people.js'
import { isPlatform, platformOf, raisedAt, shapesFloor } from './raised.js'
import { MAX_RAISED } from './sizes.js'
import { FLEX, GROUPS, hangFrom, standsOn, thingOf } from './things.js'
import { makeWalk } from './walk.js'

export const GRID = 50
const MM = 1000
const WALL_REACH = 700 // how near a wall a thing that hangs is let go to hang on it
const TOUCH = 40 // two things this far into each other only touch
const SAYS = { 0: 'south', 90: 'east', 180: 'north', 270: 'west' }

const round = Math.round
const grid = v => round(v / GRID) * GRID
export const turnOf = d => { const v = ((round(d * 10) / 10) % 360 + 360) % 360; return SAYS[v] ?? round(v * 10) / 10 }
export const degrees = item => ((degreesOf(item.faces) % 360) + 360) % 360
const swap = (plan, id, change) => ({ ...plan, items: plan.items.map(i => (i.id === id ? change(i) : i)) })
export const find = (plan, id) => plan.items.find(i => i.id === id) || null

/** Its middle and size in millimetres: { mid: [x, y], wide (along its front), deep }. */
export function boxOf(item) {
  const f = frameOf(item)
  return { mid: f.mid.map(v => round(v * MM)), wide: round(f.size[0] * MM), deep: round(f.size[1] * MM) }
}
const cornersOf = item => footprintOf(item).map(p => p.map(v => v * MM))
/** [left, top, right, bottom] round what it covers. */
export function edgesOf(item) {
  const pts = cornersOf(item)
  return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))]
}

const stairs = (item, to) => (item.options?.base ? { options: { ...item.options, base: { ...item.options.base, spot: to(item.options.base.spot) } } } : {})
/** The thing as it is, that far to the right and down. */
export function shifted(item, dx, dy) {
  const by = ([x, y]) => [round(x + dx), round(y + dy)]
  const more = stairs(item, by)
  if (item.at) return { ...item, at: [round(item.at[0] + dx), round(item.at[1] + dy), round(item.at[2] + dx), round(item.at[3] + dy)], ...more }
  if (item.spot) return { ...item, spot: by(item.spot), ...more }
  return { ...item, outline: item.outline.map(by), ...more }
}
/** As a middle and a size: what a thing that is turned or resized needs. */
function asSpot(item) {
  if (!item.at) return item
  const { mid, wide, deep } = boxOf(item)
  const { at: _, ...rest } = item
  return { ...rest, spot: mid, size: [wide, deep] }
}

// ── Rooms and walls ──────────────────────────────────────────────

/**
 * The sides a thing can hang on: each wall that comes down to a person's height,
 * as { line, n } with `n` the way its inside looks (the right of the line as it
 * is walked on the sheet), and the other way too where another room is behind it.
 */
function sidesOf(plan) {
  const out = []
  for (const w of plan.walls || []) {
    if ((w.z?.[0] ?? 0) > 1200) continue
    for (let i = 1; i < w.line.length; i += 1) {
      const line = [w.line[i - 1], w.line[i]]
      const [ex, ey] = [line[1][0] - line[0][0], line[1][1] - line[0][1]]
      const long = Math.hypot(ex, ey)
      if (long < 100) continue
      const n = [-ey / long, ex / long]
      out.push({ line, n, back: 0 })
      const thick = w.thick || 100
      // One that stands in a room is hung on from both sides.
      if (w.inner) { out.push({ line: [line[1], line[0]], n: [-n[0], -n[1]], back: thick }); continue }
      const mid = [(line[0][0] + line[1][0]) / 2 - n[0] * (thick + 200), (line[0][1] + line[1][1]) / 2 - n[1] * (thick + 200)]
      if (plan.rooms.some(r => inside(r.outline, mid))) out.push({ line: [line[1], line[0]], n: [-n[0], -n[1]], back: thick })
    }
  }
  return out
}

/** On the nearest wall to `mid`, its back to it: { mid, faces } or null with none near. */
function onWall(plan, item, mid, reach) {
  const { wide, deep } = boxOf(item)
  // As it lies: how far it goes to its sides and back from its middle.
  const [left, right, back] = leanOf(item)?.spread.map(v => v * MM) || [-wide / 2, wide / 2, -deep / 2]
  let best = null
  for (const s of sidesOf(plan)) {
    const { far, near } = toLine(mid, s.line)
    if (far > reach) continue
    // On the side of it the thing is.
    const ahead = (mid[0] - near[0]) * s.n[0] + (mid[1] - near[1]) * s.n[1]
    const score = far + (ahead < 0 ? 300 : 0)
    if (!best || score < best.score) best = { ...s, near, score }
  }
  if (!best) return null
  const [[ax, ay], [bx, by]] = best.line
  const long = Math.hypot(bx - ax, by - ay)
  const along = [(bx - ax) / long, (by - ay) / long]
  // Along the wall in steps of the grid, and never past its end.
  const half = Math.min(right - left, long) / 2
  const t = Math.max(half, Math.min(long - half, grid((best.near[0] - ax) * along[0] + (best.near[1] - ay) * along[1])))
  // What makes a hole in the wall is in the line of it, not on its face.
  const out = CUTS.has(item.kind) ? (item.kind === 'plainDoor' || item.kind === 'slidingDoors' ? deep / 2 : 0) + best.back : best.back - back
  const at = [ax + along[0] * t + best.n[0] * out, ay + along[1] * t + best.n[1] * out]
  return { mid: at.map(round), faces: turnOf(Math.atan2(best.n[0], best.n[1]) * 180 / Math.PI) }
}

/** A table without its seats. */
const alone = item => (item.options?.seats ? { ...item, options: { ...item.options, seats: 0 } } : item)

/** Upright, or lying flat on a side of it. */
const isLevel = item => [item.lean, item.tip].every(v => !((v || 0) % 90))

/** The top of what is under a point: a counter or bench up to a person's chest. Null for the floor. */
function topUnder(plan, id, mid) {
  let best = null
  for (const i of plan.items) {
    if (i.id === id || i.solid === false || standsOn(i) || !isLevel(i)) continue
    const high = reachesOf(i)[1]
    if (high < 500 || high > 1300 || !inside(cornersOf(alone(i)), mid)) continue
    best = Math.max(best ?? 0, high)
  }
  return best
}
/** What stands on a top, as high as the one that is under it now. */
export function settled(plan, item) {
  if (standsOn(item) !== 'top') return item
  const at = topUnder(plan, item.id, boxOf(item).mid)
  if (at == null || at === item.z?.[0]) return item
  const tall = (item.z?.[1] ?? 0) - (item.z?.[0] ?? 0)
  return { ...item, z: [at, at + tall] }
}

// ── Changes ──────────────────────────────────────────────────────

/** Straight lines a thing (or several, by `ids`) may stick to, across (x) and down (y): rooms' and walls' own, and its neighbours' sides. */
function linesNear(plan, ids) {
  const [xs, ys] = [new Set(), new Set()]
  const line = ([ax, ay], [bx, by]) => { if (Math.abs(ax - bx) < 2) xs.add(ax); if (Math.abs(ay - by) < 2) ys.add(ay) }
  for (const r of plan.rooms) r.outline.forEach((p, i) => line(p, r.outline[(i + 1) % r.outline.length]))
  for (const w of plan.walls || []) w.line.forEach((p, i) => i && line(w.line[i - 1], p))
  for (const i of plan.items) {
    if (ids.has(i.id) || standsOn(i) === 'top') continue
    const [x1, y1, x2, y2] = edgesOf(i)
    xs.add(x1).add(x2); ys.add(y1).add(y2)
  }
  return [[...xs], [...ys]]
}

export function moveTo(plan, id, mid, reach = 120) {
  const item = find(plan, id)
  if (!item) return { plan, lines: [] }
  const here = onLevel(plan, item.level)
  if (standsOn(item) === 'wall') {
    const w = onWall(here, item, mid, WALL_REACH)
    if (w) {
      const now = asSpot(item)
      return { plan: swap(plan, id, () => (now.spot ? { ...now, spot: w.mid, faces: w.faces } : shifted(item, w.mid[0] - boxOf(item).mid[0], w.mid[1] - boxOf(item).mid[1]))), lines: [] }
    }
  }
  const was = boxOf(item).mid
  const there = shifted(item, mid[0] - was[0], mid[1] - was[1])
  const { by, lines } = stuck(here, new Set([id]), edgesOf(there), reach)
  return { plan: swap(plan, id, () => settled(here, shifted(there, ...by))), lines }
}
/**
 * How much further what has these edges goes to stick to what is near on its level ('here', onLevel()), and the lines it
 * stuck to: its left or right side (top or bottom) to the nearest line, else its left (top) side to the grid.
 */
export function stuck(here, ids, edges, reach) {
  const lines = []
  const by = linesNear(here, ids).map((to, k) => {
    let best = null
    for (const v of to) for (const e of [edges[k], edges[k + 2]]) if (Math.abs(v - e) <= reach && (!best || Math.abs(v - e) < Math.abs(best.by))) best = { by: v - e, v }
    if (!best) return grid(edges[k]) - edges[k]
    lines.push({ [k ? 'y' : 'x']: best.v })
    return best.by
  })
  return { by, lines }
}

export function turnTo(plan, id, to) {
  return swap(plan, id, item => {
    if (!item.outline) return { ...asSpot(item), faces: turnOf(to) }
    // An outline is turned point by point about its middle. y runs down the sheet: a turn to the left there is plus here.
    const by = (to - degrees(item)) * Math.PI / 180
    const { mid } = boxOf(item)
    const about = ([x, y]) => { const [dx, dy] = [x - mid[0], y - mid[1]]; return [round(mid[0] + dx * Math.cos(by) + dy * Math.sin(by)), round(mid[1] - dx * Math.sin(by) + dy * Math.cos(by))] }
    return { ...item, outline: item.outline.map(about), faces: turnOf(to) }
  })
}

/** What can lean and lie: not what shapes a wall or a floor. */
export const leans = item => !CUTS.has(item.kind) && !spans(item) && !shapesFloor(item) && item.kind !== 'staircase'
const angle = v => { const d = ((round(v * 10) + 1800) % 3600 + 3600) % 3600 - 1800; return d === -1800 ? 180 : d / 10 || 0 }
/** Leans it to its front (below 0 to its back) and tips it to its right, in degrees (leanOf(), frame.js); 0 and 0 is upright. On a wall its back stays against it. */
export function leanTo(plan, id, { lean, tip }) {
  return swap(plan, id, item => {
    if (!leans(item)) return item
    const { lean: a, tip: b, ...rest } = item
    const [l, t] = [angle(lean ?? a ?? 0), angle(tip ?? b ?? 0)]
    const next = { ...rest, ...(l ? { lean: l } : {}), ...(t ? { tip: t } : {}) }
    if (standsOn(item) !== 'wall') return next
    const back = i => leanOf(i)?.spread[2] ?? -frameOf(i).size[1] / 2
    const by = (back(item) - back(next)) * MM
    return shifted(next, ...frameOf(item).n.map(v => v * by))
  })
}

const between = (v, lo, hi) => Math.max(lo, Math.min(hi, round(v)))
export function sizeTo(plan, id, { wide, deep, z }) {
  return swap(plan, id, item => {
    // How large a way is follows from how far it climbs (changeWay()).
    if (spans(item)) return item
    const box = boxOf(item)
    const least = limitsOf(item)
    const [w, d] = [between(wide ?? box.wide, ...least.wide), between(deep ?? box.deep, ...least.deep)]
    const low = z && isPlatform(item) ? 0 : z?.[0]
    const high = z ? { z: [between(low, 0, 10000), between(low + between(z[1] - z[0], ...least.high), 5, 12000)] } : {}
    if (w === box.wide && d === box.deep) return { ...item, ...high }
    if (!item.outline) return { ...asSpot(item), size: [w, d], ...high }
    const to = ([x, y]) => [round(box.mid[0] + (x - box.mid[0]) * w / box.wide), round(box.mid[1] + (y - box.mid[1]) * d / box.deep)]
    return { ...item, outline: item.outline.map(to), ...high }
  })
}

/** How small and how large each of its sizes may be, in millimetres: one drawn from a file only a little off its usual. */
export function limitsOf(item) {
  const thing = thingOf(item)
  if (isPlatform(item)) return { wide: [500, 20000], deep: [500, 20000], high: [50, MAX_RAISED] }
  if (isWallPiece(item)) return { wide: [50, 20000], deep: [20, 20000], high: [50, 12000] }
  if (item.kind === 'void') return { wide: [200, 20000], deep: [200, 20000], high: [300, 2500] }
  const near = v => [Math.ceil(v * (1 - FLEX)), Math.floor(v * (1 + FLEX))]
  return thing?.file ? { wide: near(thing.size[0]), deep: near(thing.size[1]), high: near(thing.z[1] - thing.z[0]) } : { wide: [20, 20000], deep: [10, 20000], high: [5, 12000] }
}

/** A part in a colour of its own, or as it comes (null). */
export function colourPart(plan, id, part, colour) {
  const { [part]: was, ...rest } = find(plan, id)?.options?.look || {}
  const look = colour == null ? rest : { ...rest, [part]: colour }
  return change(plan, id, { options: { look: Object.keys(look).length ? look : null } })
}

/** A way's own sizes and shape (a food lift's too), or the levels it joins: its size on the floor follows (ways.js). */
export function changeWay(plan, id, { options, joins }) {
  return settleWays(swap(plan, id, i => ({ ...i, ...(joins ? { joins } : {}), options: Object.fromEntries(Object.entries({ ...i.options, ...options }).filter(([, v]) => v != null)) })))
}

/** A name, or options (a till's stand, a kiosk's sides, how many screens). */
export function change(plan, id, { options, ...patch }) {
  return swap(plan, id, item => {
    const next = { ...item, ...patch }
    if (!options) return next
    const all = Object.fromEntries(Object.entries({ ...item.options, ...options }).filter(([, v]) => v != null))
    if (all.count) all.count = between(all.count, 1, MAX_IN_A_ROW)
    if (!Object.keys(all).length) { delete next.options; return next }
    return { ...next, options: all }
  })
}

/** Another sort of the same kind (things.js, `sort`), at its usual size: a hob with 6 burners for one with 4. Its back stays where it is. */
export function sortTo(plan, id, thing) {
  const item = find(plan, id)
  if (!item || item.kind !== thing.kind) return plan
  const { deep } = boxOf(item)
  const next = sizeTo(swap(plan, id, i => ({ ...i, options: { ...thing.options, ...(i.options?.look ? { look: i.options.look } : {}) } })), id, { wide: thing.size[0], deep: thing.size[1] })
  const { n } = frameOf(item)
  return swap(next, id, i => shifted(i, ...[0, 1].map(a => round(n[a] * (thing.size[1] - deep) / 2))))
}

const newId = (plan, stem) => { const ids = new Set(plan.items.map(i => i.id)); let n = 1; while (ids.has(stem + '-' + n)) n += 1; return stem + '-' + n }
/** 'Till 3' for a third till: the first number none of them has. */
function newName(plan, name) {
  const names = new Set(plan.items.map(i => (i.name || '').toLowerCase()))
  let n = 1
  while (names.has((name + ' ' + n).toLowerCase())) n += 1
  return name + ' ' + n
}

/** Walking on one level (onLevel()) and no other: a place on it needs no level named. */
const walkOn = level => { const walk = makeWalk({ view: level.view, rooms: level.rooms, walls: level.walls, items: level.items }); return { ...walk, near: p => walk.near(p.slice(0, 2)) } }
const COUNTERS = ['counter', 'barCounter', 'cabinet', 'drawerBench', 'sinkTable', 'counterFridge', 'butcherBlock']
const nearFirst = mid => (a, b) => Math.hypot(a.mid[0] - mid[0], a.mid[1] - mid[1]) - Math.hypot(b.mid[0] - mid[0], b.mid[1] - mid[1])
/** The first of these ({ mid, faces }) that `fits`, the nearest first. */
const firstFit = (places, mid, fits) => places.sort(nearFirst(mid)).find(fits)
/** Two things in each other, not only touching. */
export const over = (a, b) => beside(reachesOf(a), reachesOf(b)) && solidsOf(a).some(p => solidsOf(b).some(q => onTop(drawnIn(p, TOUCH), drawnIn(q, TOUCH))))
/** How badly a thing would stand there on its level (onLevel()): 2 outside the rooms, 1 on another thing, 0 well. */
export function inTheWay({ rooms, items }, item) {
  const [a, b, c, d] = edgesOf(item)
  if (![[a + 1, b + 1], [c - 1, b + 1], [c - 1, d - 1], [a + 1, d - 1]].every(p => rooms.some(r => inside(r.outline, p)))) return 2
  return items.some(o => o.solid !== false && o.id !== item.id && over(item, o)) ? 1 : 0
}
/** As high as one another somewhere: neither is over the other. */
const beside = ([lo, hi], [l, h]) => lo < h - 20 && l < hi - 20
/** Before a cold room's door, that far from it. */
const doorOf = (item, reach) => { const f = frameOf(item); const { at } = standAt(item, 1, reach); const by = coldRoomOf(item).at; return { at: [at[0] + f.right[0] * by, at[1] + f.right[1] * by, at[2]] } }
/** Someone can stand on this side of it (1 its front, -1 its back). */
const roomBy = (walk, item, side, reach) => { const { at } = standAt(item, side, reach); const p = walk.near(at); return Math.hypot(p[0] - at[0], p[1] - at[1]) < 0.45 }

/**
 * Where a thing goes on a counter: clear of what stands there, facing a side
 * where someone can stand. A till looks at the staff, who have the less room
 * (or the way the other tills look); anything else looks away from the wall.
 */
function onCounter(plan, item, mid) {
  const all = plan.items.filter(i => COUNTERS.includes(i.kind) && i.solid !== false && (i.z?.[1] ?? 0) >= 500 && (i.z?.[1] ?? 0) <= 1300)
  const till = item.kind === 'till'
  const bases = till && all.some(i => i.kind === 'counter') ? all.filter(i => i.kind === 'counter') : all
  if (!bases.length) return null
  const walk = walkOn(plan)
  const taken = plan.items.filter(i => standsOn(i) === 'top')
  const lines = plan.rooms.flatMap(r => r.outline.map((p, i) => [p, r.outline[(i + 1) % r.outline.length]]))
  const others = plan.items.filter(i => i.kind === 'till').map(degrees)
  const places = []
  for (const base of bases) {
    const shape = cornersOf(base)
    const [x1, y1, x2, y2] = edgesOf(base)
    const ways = [0, 90, 180, 270].map(d => (d + (base.outline ? 0 : degrees(base))) % 360)
    for (let y = y1 + 150; y <= y2 - 150; y += 100) for (let x = x1 + 150; x <= x2 - 150; x += 100) {
      if (inside(shape, [x, y])) for (const faces of ways) places.push({ mid: [x, y], faces })
    }
  }
  const stands = p => ({ ...item, spot: p.mid, faces: p.faces })
  // Its middle and the middles of its sides over the counter, so it neither hangs off nor lies across.
  const holds = i => { const { mid: m, wide, deep } = boxOf(i); const { n, right } = frameOf(i); return [[0, 0], [wide * 0.42, 0], [-wide * 0.42, 0], [0, deep * 0.3], [0, -deep * 0.3]].every(([a, b]) => topUnder(plan, i.id, [m[0] + right[0] * a + n[0] * b, m[1] + right[1] * a + n[1] * b]) != null) }
  const clear = i => holds(i) && !taken.some(t => onTop(drawnIn(i, 5), drawnIn(t, 5)))
  const found = firstFit(places, mid, p => { const i = stands(p); return clear(i) && roomBy(walk, i, 1, 0.3) && (!till || roomBy(walk, i, -1, 0.6)) }) || firstFit(places, mid, p => clear(stands(p)))
  if (!found) return null
  const other = { ...found, faces: (found.faces + 180) % 360 }
  if (!clear(stands(other)) || !roomBy(walk, stands(other), 1, 0.3)) return found
  const room = p => { const { at } = standAt(stands(p), 1, 0.9); return Math.min(...lines.map(l => toLine(at.map(v => v * MM), l).far)) }
  if (till) {
    if (others.includes(found.faces) !== others.includes(other.faces)) return others.includes(found.faces) ? found : other
    return room(found) <= room(other) ? found : other
  }
  return room(found) >= room(other) ? found : other
}

/** The spots where people stand at the tills and kiosks, step on and off stairs and lifts, and reach into a food lift: nothing is added on them. */
const standing = plan => plan.items.flatMap(i => (i.kind === 'till' ? [standAt(i, 1, 0.3), standAt(i, -1, 0.75)]
  : i.kind === 'kiosk' ? (i.options?.sides === 2 ? [1, -1] : [1]).map(side => standAt(i, side, 0.5)) : [])).map(p => p.at.slice(0, 2).map(v => v * MM))
  .concat(plan.items.filter(spans).flatMap(i => gatesOf(plan, i).filter(g => g.level === plan.level).map(g => g.at)))

/** Free floor for it, as near as there is, with room for people at it and at what is there. */
function onFloor(plan, item, mid) {
  const solids = plan.items.filter(i => i.solid !== false)
  const [x1, y1, x2, y2] = plan.view
  const places = []
  for (let y = y1; y <= y2; y += 200) for (let x = x1; x <= x2; x += 200) places.push({ mid: [grid(mid[0]) + x - x1 - grid((x2 - x1) / 2), grid(mid[1]) + y - y1 - grid((y2 - y1) / 2)] })
  const used = item.kind === 'kiosk'
  const walk = used ? walkOn(plan) : null
  const kept = standing(plan)
  const sides = item.options?.sides === 2 ? [1, -1] : [1]
  const found = firstFit([{ mid }, ...places], mid, p => {
    const i = { ...item, spot: p.mid }
    return cornersOf(i).every(c => plan.rooms.some(r => inside(r.outline, c))) && !solids.some(s => over(i, s)) && !kept.some(p => { const pts = cornersOf(i); return inside(pts, p) || pts.some((c, k) => toLine(p, [c, pts[(k + 1) % pts.length]]).far < 400) })
      && (!used || (sides.every(side => roomBy(walk, i, side, 0.5)) && (w => sides.every(side => roomBy(w, i, side, 0.5)))(walkOn({ ...plan, items: [...plan.items, i] }))))
  })
  return found || null
}

/** A raised floor goes under what is there already: as near as all of it is in the rooms. */
const underAll = (plan, item, mid) => onFloor({ ...plan, items: [] }, item, mid)

/** Every place along the walls of a level with its back to one. */
function alongWalls(plan, item) {
  return sidesOf(plan).flatMap(({ line: [a, b] }) => {
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 250))
    return Array.from({ length: n + 1 }, (_, k) => onWall(plan, item, [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], 300)).filter(Boolean)
  })
}
/** A free piece of wall, as near as there is. */
function onFreeWall(plan, item, mid) {
  const hung = plan.items.filter(i => i.solid === false && standsOn(i) !== 'top')
  return firstFit(alongWalls(plan, item), mid, p => { const i = { ...item, spot: p.mid, faces: p.faces }; return !hung.some(h => over({ ...i, size: [i.size[0], i.size[1] + 200] }, h)) }) || onWall(plan, item, mid, Infinity)
}

/** Where a way fits on both its levels: clear floor under it, a room over it, and somewhere to step on and off; null when nowhere. A food lift goes with its back to a wall if it can. */
function onBoth(plan, item, mid) {
  const levels = item.joins.map(l => onLevel(plan, l))
  const walks = makeWalk({ ...plan, items: plan.items.filter(i => i.id !== item.id) })
  const [x1, y1, x2, y2] = plan.view
  const places = []
  for (let y = y1; y <= y2; y += 250) for (let x = x1; x <= x2; x += 250) for (const faces of ['south', 'east', 'north', 'west']) places.push({ mid: [grid(x), grid(y)], faces })
  const solids = levels.map(l => l.items.filter(i => i.solid !== false).flatMap(solidsOf).map(i => drawnIn(i, TOUCH)))
  const fits = p => {
    const i = { ...item, spot: p.mid, faces: p.faces }
    const [pts, small] = [cornersOf(i), drawnIn(i, TOUCH)]
    return gatesOf(plan, i).every(({ level, at }) => walks.isFree(at[0] / MM, at[1] / MM, level))
      && levels.every((l, k) => pts.every(c => l.rooms.some(r => inside(r.outline, c))) && !solids[k].some(q => onTop(small, q)))
  }
  // Not over a door, a window or a picture on any of them.
  const hung = levels.flatMap(l => l.items.filter(i => i.solid === false && standsOn(i) === 'wall'))
  const bare = p => !hung.some(h => over({ ...item, spot: p.mid, faces: p.faces, size: [item.size[0], item.size[1] + 200] }, h))
  return (isHoist(item) && firstFit(alongWalls(levels[0], item), mid, p => bare(p) && fits(p))) || firstFit(places, mid, fits) || null
}
/** Stairs, an escalator or a lift from this level to the next one up, or down when there is none. With one level only null, but a food lift, which then opens on that. */
function addWay(plan, thing, at, level) {
  const up = nextTo(plan, level, 1)
  const joins = [up ? null : nextTo(plan, level, -1)?.id, level, up?.id].filter(Boolean)
  if (joins.length < 2 && !isHoist(thing)) return { plan, id: null }
  const id = newId(plan, thing.key)
  const item = { id, kind: thing.kind, name: newName(plan, thing.called || thing.name), level: joins[0], joins, spot: at.map(round), size: [...thing.size], z: [...thing.z], faces: 'south', options: { ...thing.options } }
  const sized = settleWays({ ...plan, items: [...plan.items, item] })
  const to = onBoth(sized, find(sized, id), at)
  return { plan: to ? swap(sized, id, i => ({ ...i, spot: to.mid, faces: to.faces })) : sized, id }
}

const newItem = (whole, thing, level, mid) => ({ id: newId(whole, thing.key), level, kind: thing.kind, name: newName(whole, thing.called || thing.name), spot: mid.map(round), size: [...thing.size], z: [...thing.z], faces: 'south', ...(thing.solid === false ? { solid: false } : {}), ...(thing.options ? { options: { ...thing.options } } : {}) })

/**
 * A thing exactly where a drawing has it, not where there is room: its middle, the way it
 * looks in degrees and its size (null: its usual). On a wall when it hangs on one, its sides
 * along what is near (`reach`). `id` null when it is no thing to place so.
 */
export function placeThing(whole, thing, { mid, faces = 0, wide = null, deep = null, options = null }, level = groundOf(whole), reach = 80) {
  if (spans(thing)) return { plan: whole, id: null }
  const item = { ...newItem(whole, thing, level, mid), faces: turnOf(faces) }
  if (thing.on === 'ceiling') item.z = hangFrom(thing, thing.z, levelOf(whole, level).high)
  if (options) item.options = { ...item.options, ...options }
  const put = sizeTo({ ...whole, items: [...whole.items, item] }, item.id, { wide, deep })
  return { plan: moveTo(put, item.id, mid, reach).plan, id: item.id }
}

/** Puts a thing from the catalogue (things.js) near a place: where it is free, on a counter or a wall when it goes on one. */
export function addThing(whole, thing, at, level = groundOf(whole)) {
  if (spans(thing)) return addWay(whole, thing, at, level)
  const plan = onLevel(whole, level)
  const mid = at.map(round)
  const item = newItem(whole, thing, level, mid)
  const { id } = item
  const to = (thing.on === 'wall' ? onFreeWall : thing.on === 'top' ? onCounter : isPlatform(thing) ? underAll : thing.solid === false ? () => null : onFloor)(plan, item, mid)
  // From the ceiling of its own level, however high that is.
  if (thing.on === 'ceiling') item.z = hangFrom(thing, thing.z, round(plan.high * MM))
  if (isWallPiece(item)) item.z = [0, round(plan.high * MM)] // as high as a wall
  const put = { ...item, ...(to ? { spot: to.mid.map(round) } : {}), ...(to?.faces != null ? { faces: typeof to.faces === 'string' ? to.faces : turnOf(to.faces) } : {}) }
  return { plan: { ...whole, items: [...whole.items, settled(plan, put)] }, id }
}

/** The same again, that far from it, with an id and a name of its own and in no group. */
export function againAt(plan, item, dx, dy) {
  const { group: _, ...rest } = item
  const id = newId(plan, item.id.replace(/-\d+$/, ''))
  const name = newName(plan, (item.name || thingOf(item)?.called || thingOf(item)?.name || 'Thing').replace(/ \d+$/, ''))
  return { plan: { ...plan, items: [...plan.items, shifted({ ...rest, id, name }, dx, dy)] }, id }
}
/** The same again, beside it. */
export function copyOf(plan, id) {
  const item = find(plan, id)
  if (!item) return { plan, id }
  const { wide } = boxOf(item)
  return againAt(plan, item, ...frameOf(item).right.slice(0, 2).map(v => v * wide))
}

/**
 * A walk in freezer against a cold room, its door in there: behind it, else on the side where it
 * stands better.
 */
export function addFreezer(plan, id) {
  const thing = GROUPS.flatMap(g => g.things).find(t => t.key === 'walk-in-freezer')
  const room = find(plan, id)
  const { mid, wide, deep } = boxOf(room)
  const f = frameOf(room)
  const own = thing.size[1]
  const at = (way, far, faces, along) => ({ faces: turnOf(faces), spot: mid.map((v, k) => round(v + way[k] * (far + own) / 2)), size: [Math.max(1500, Math.min(along, 4000)), own] })
  const back = f.n.map(v => -v)
  const places = [at(back, deep, degrees(room), wide), at(f.right, wide, degrees(room) - 90, deep), at(f.right.map(v => -v), wide, degrees(room) + 90, deep)]
  const here = onLevel(plan, room.level)
  const item = { ...newItem(plan, thing, room.level, mid), z: [...(room.z || thing.z)] }
  const made = places.map(p => ({ ...item, ...p })).map(i => ({ i, wrong: inTheWay(here, i) })).reduce((a, b) => (b.wrong < a.wrong ? b : a)).i
  return { plan: { ...plan, items: [...plan.items, made] }, id: made.id }
}

export function without(plan, id) {
  const cooks = plan.spots?.cooks?.map(r => r.filter(x => x !== id)).filter(r => r.length)
  return { ...plan, items: plan.items.filter(i => i.id !== id), ...(cooks ? { spots: { ...plan.spots, cooks } } : {}) }
}

/** A plan with nothing on it yet: a room goes on it before it is shown or saved. */
export const barePlan = name => ({ format: 2, name, accent: 0xb8452f, view: [0, 0, 2000, 2000], levels: [{ ...GROUND }], rooms: [], walls: [], items: [], looks: [], spots: { auto: true } })
export function emptyRoom({ wide, deep, name = 'My restaurant', shape = 'rect', corners }) {
  const [w, d] = [between(wide, 2000, 38000), between(deep, 2000, 38000)]
  return addRoom(barePlan(name), GROUND.id, outlineOf(shape, { wide: w, deep: d, corners }), { at: [0, 0] }).plan
}

// ── Where people stand ───────────────────────────────────────────

const COOKING = ['wokCooker', 'gasHob', 'fryer', 'fryBin', 'sauceTable', 'drawerBench', 'drawerWarmer', 'chargrill', 'noodleBoiler', 'pizzaOven', 'domeOven', 'pizzaCounter', 'saladCounter', 'butcherBlock', 'teppanTable', 'griddle', 'kebabGrill', 'contactGrill', 'salamander', 'inductionHob', 'convectionOven', 'coldRoom']
const MUST_REACH = new Set(['teppanTable', 'griddle', 'kebabGrill', 'contactGrill', 'salamander', 'inductionHob', 'convectionOven', 'coldRoom'])
/** With `spots.auto`, the door, the queue, the collection point and the cooks follow what is on the plan. */
export function peopleOn(before) {
  // Where one cold room opens into another first: people go through there.
  const plan = coldWays(before)
  if (!plan.spots?.auto) return plan
  const walk = makeWalk(plan)
  const mm = ([x, y, level]) => [round(x * MM), round(y * MM), level]
  const ground = groundOf(plan)
  const street = onLevel(plan, ground).rooms
  if (!street.length) return { ...plan, spots: { auto: true } }
  const [x1, y1, x2, y2] = street.reduce((e, r) => r.outline.reduce((a, [x, y]) => [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)], e), [Infinity, Infinity, -Infinity, -Infinity])
  // In from the street: the sliding doors, else a door that is no door between two rooms.
  const doors = plan.items.filter(i => i.level === ground && PASSES.has(i.kind) && i.kind !== 'stripCurtain')
  const outer = i => [1, -1].some(side => { const p = standAt(i, side, 0.6).at.slice(0, 2).map(v => v * MM); return !street.some(r => inside(r.outline, p)) })
  const way = doors.find(i => i.kind === 'slidingDoors') || doors.find(outer)
  const inward = way && [1, -1].find(side => { const p = standAt(way, side, 0.6).at.slice(0, 2).map(v => v * MM); return street.some(r => inside(r.outline, p)) })
  const door = way ? mm(walk.near(standAt(way, inward || 1, 0.5).at)) : mm(walk.near([(x1 + x2) / 2 / MM, y2 / MM, ground]))
  const tills = plan.items.filter(i => i.kind === 'till')
  const spots = { auto: true, door, tillStaff: Math.min(tills.length, 3) }
  if (tills.length) {
    // Where the guests are: the tills by the door, then those they can get to.
    const from = [door[0] / MM, door[1] / MM, door[2]]
    const near = tills.filter(t => t.level === ground)
    const last = (near.length ? near : tills.filter(t => walk.reaches(from, walk.near(standAt(t, -1, 0.8).at)))).at(-1) || tills.at(-1)
    const { at, look } = standAt(last, -1, 0.8)
    const right = frameOf(last).right
    const collect = walk.near([at[0] - right[0] * 1.2, at[1] - right[1] * 1.2, at[2]])
    spots.collect = mm(collect)
    spots.collectLook = look.map(v => round(v * 100) / 100)
    const wait = []
    for (let out = 1; out <= 3; out += 0.8) for (let side = -1.4; side <= 1.5; side += 1.4) {
      const p = [collect[0] - look[0] * out + right[0] * side, collect[1] - look[1] * out + right[1] * side, collect[2]]
      if (wait.length < 6 && walk.isFree(...p)) wait.push(mm(p))
    }
    if (wait.length) spots.wait = wait
  }
  // Where a cook can stand at it: a table against a wall has nobody behind it.
  const stations = plan.items.filter(i => COOKING.includes(i.kind) && (!MUST_REACH.has(i.kind) || (({ at }) => { const p = walk.near(at); return Math.hypot(p[0] - at[0], p[1] - at[1]) < 0.6 })(cookAt(i)))).slice(0, 24)
  // Nobody works in a cold room: a cook goes there last, on a round that begins where they wait.
  const [work, cold] = [false, true].map(c => stations.filter(i => (i.kind === 'coldRoom') === c).map(i => i.id))
  const cooks = [0, 1, 2].map(k => work.filter((_, i) => i % 3 === k)).filter(r => r.length)
  if (cooks.length) cold.forEach((id, i) => cooks[i % cooks.length].push(id))
  if (cooks.length) spots.cooks = cooks
  return { ...plan, spots }
}

// ── What is worth a look ─────────────────────────────────────────

/** Two outlines over one another, more than by touching. */
function onTop(a, b) {
  if (cornersSides(a).some(s => cornersSides(b).some(t => sidesCross(s, t)))) return true
  // Side along side no line crosses: look at spots all over the piece they could share.
  const reach = (pts, k) => [Math.min(...pts.map(p => p[k])), Math.max(...pts.map(p => p[k]))]
  const [[x1, x2], [y1, y2]] = [0, 1].map(k => { const [p, q] = [reach(a, k), reach(b, k)]; return [Math.max(p[0], q[0]), Math.min(p[1], q[1])] })
  if (x2 <= x1 || y2 <= y1) return false
  for (let i = 0.5; i < 6; i += 1) for (let j = 0.5; j < 6; j += 1) { const p = [x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * j / 6]; if (inside(a, p) && inside(b, p)) return true }
  return false
}
/** The corners drawn in by `by` on every side, for a thing turned any way. */
function drawnIn(item, by) {
  if (leanOf(item)) return drawnIn(solidsOf(item)[0], by)
  const box = boxOf(item)
  if (frameOf(item).outline && !item.outline) return cornersOf(item).map(([x, y]) => [x + Math.sign(box.mid[0] - x) * by, y + Math.sign(box.mid[1] - y) * by])
  if (item.outline) return cornersOf({ ...item, outline: item.outline.map(([x, y]) => [x + Math.sign(box.mid[0] - x) * by, y + Math.sign(box.mid[1] - y) * by]) })
  // From its corners as they are: a table's seats are in them.
  const pts = cornersOf(item)
  const mid = [0, 1].map(k => pts.reduce((n, p) => n + p[k], 0) / 4)
  const [wide, deep] = [Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1])]
  return cornersOf({ faces: item.faces, spot: mid, size: [Math.max(10, wide - 2 * by), Math.max(10, deep - 2 * by)] })
}

/**
 * What is wrong with a floor plan, as [{ id | room | wall, level, text }]: the thing, room or wall
 * it is about, and the level it is on. Worth a look, never a refusal.
 */
export function problemsOf(plan) {
  const out = [...roomProblems(plan)]
  const walk = makeWalk(plan)
  for (const l of plan.levels) if (onLevel(plan, l.id).rooms.length) out.push(...problemsOn(onLevel(plan, l.id), walk))
  out.push(...waysWrong(plan, walk))
  return out
}

const nameOf = i => i.name || thingOf(i)?.name || 'Something'
/** Stairs, escalators, lifts and food lifts that can't work, and levels nobody can get to. */
function waysWrong(plan, walk) {
  const out = []
  for (const i of plan.items.filter(spans)) {
    const food = isHoist(i)
    for (const text of trouble(plan, i)) out.push({ id: i.id, level: i.level, text: nameOf(i) + ' ' + text })
    const pts = cornersOf(i)
    for (const { level, at } of gatesOf(plan, i)) {
      const { name } = levelOf(plan, level)
      const { rooms } = onLevel(plan, level)
      const say = text => out.push({ id: i.id, level, text })
      if (!rooms.some(r => inside(r.outline, at))) say(`${nameOf(i)} ${food ? 'opens' : 'comes out'} where ${name} has no floor.`)
      else if (!walk.isFree(at[0] / MM, at[1] / MM, level)) say(`${food ? `Nobody can stand at ${nameOf(i)}` : `There is no room to step on or off ${nameOf(i)}`} on ${name}. Move it, turn it, or clear the floor in front of it.`)
      else if (!food && level !== i.level && !pts.every(p => rooms.some(r => inside(r.outline, p) || r.outline.some((c, k) => toLine(p, [c, r.outline[(k + 1) % r.outline.length]]).far < 250)))) say(`${nameOf(i)} comes up partly outside the rooms of ${name}.`)
    }
  }
  if (plan.levels.length > 1) {
    const from = plan.spots?.door ? plan.spots.door.map((v, k) => (k < 2 ? v / MM : v)) : null
    for (const l of plan.levels) {
      const room = onLevel(plan, l.id).rooms[0]
      if (!room || !from || l.id === from[2]) continue
      const [x, y] = room.outline.reduce((a, p) => [a[0] + p[0] / room.outline.length / MM, a[1] + p[1] / room.outline.length / MM], [0, 0])
      if (!walk.reaches(from, walk.near([x, y, l.id]))) out.push({ level: l.id, text: `Nobody can get to ${l.name}: add stairs, an escalator or a lift.` })
    }
  }
  return out
}

// What may run into one another: walls do.
const builds = i => isWallPiece(i) || i.kind === 'plainColumn' || i.kind === 'roundColumn'
/** One level's things (onLevel()). */
function problemsOn(plan, walk) {
  const out = []
  const say = (item, text) => out.push({ id: item.id, level: plan.level, text })
  const called = nameOf
  const rooms = plan.rooms.map(r => r.outline)
  const lines = rooms.flatMap(pts => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]))
  const indoors = p => rooms.some(r => inside(r, p)) || lines.some(l => toLine(p, l).far < 250)
  const solids = plan.items.filter(i => i.solid !== false)
  const small = new Map(solids.map(i => [i.id, solidsOf(i).map(p => drawnIn(p, TOUCH))]))
  const high = new Map(solids.map(i => [i.id, reachesOf(i)]))
  solids.forEach((a, n) => {
    // A piece of wall may stand out of the room, as a wall does; not all of it.
    if (!spans(a) && !(isWallPiece(a) ? cornersOf(a).some(indoors) : cornersOf(a).every(indoors))) return say(a, called(a) + ' is outside the room.')
    const other = solids.slice(0, n).find(b => !(builds(a) && builds(b)) && beside(high.get(a.id), high.get(b.id)) && small.get(a.id).some(p => small.get(b.id).some(q => onTop(p, q))))
    if (other) say(a, called(a) + ' and ' + called(other) + ' are on top of each other.')
    return undefined
  })
  const canStand = ({ at }) => { const near = walk.near(at); return near && Math.hypot(near[0] - at[0], near[1] - at[1]) < 0.45 }
  for (const i of plan.items) {
    // Nothing is cut out of a piece of wall.
    if (CUTS.has(i.kind) && !(plan.walls || []).some(w => toLine(boxOf(i).mid, w.line).far < 420)) {
      const p = solids.find(s => isWallPiece(s) && beside(reachesOf(i), reachesOf(s)) && (inside(cornersOf(s), boxOf(i).mid) || cornersSides(cornersOf(s)).some(l => toLine(boxOf(i).mid, l).far < 150)))
      if (p) say(i, `${called(i)} is on ${called(p)}, which can't have a door or a window in it: put a plain wall there for it.`)
    }
    if (i.solid === false && !rooms.some(r => inside(r, boxOf(i).mid)) && !lines.some(l => toLine(boxOf(i).mid, l).far < 400)) say(i, called(i) + ' is outside the room.')
    // On a raised floor with a foot over its edge.
    if (!standsOn(i) && !spans(i) && !shapesFloor(i) && (i.z?.[0] ?? 0) < 300 && i.kind !== 'balustrade') {
      const mid = frameOf(i).mid
      // A little in from its corners: it may stand right at the edge.
      const feet = footprintOf(i).map(p => { const d = far(p, mid) || 1; return along(p, mid, Math.min(0.5, TOUCH * 2 / MM / d)) })
      if (feet.map(p => Math.round(raisedAt(plan.items, p) * MM)).some(v => Math.abs(v - (i.raised || 0)) > 20)) say(i, called(i) + ' stands half on a raised floor: move it on or off.')
    }
    if (isPlatform(i)) {
      const { tiers, sides, steps } = platformOf(i)
      const f = frameOf(i)
      const at = ([a, b]) => [0, 1].map(k => f.mid[k] + f.right[k] * a + f.n[k] * b)
      const [w, d] = f.size.map(v => v / 2)
      const [l, b, r, t] = tiers.at(-1).box
      const out = { front: v => [[v * w, d + 0.35], [v * (r - 0.3), t - 0.35]], back: v => [[v * w, -d - 0.35], [v * (r - 0.3), b + 0.35]], left: v => [[-w - 0.35, v * d], [l + 0.35, v * (t - 0.3)]], right: v => [[w + 0.35, v * d], [r - 0.35, v * (t - 0.3)]] }
      if (!sides.some(s => [-0.8, -0.4, 0, 0.4, 0.8].some(v => out[s](v).every(p => walk.isFree(...at(p), plan.level))))) say(i, 'Nobody can get up onto ' + called(i) + (steps > 1 ? ': give it steps on a side with room in front of it.' : ': something is round it.'))
    }
    if (i.kind === 'till') {
      if (topUnder(plan, i.id, boxOf(i).mid) == null) say(i, called(i) + ' has nothing to stand on: put it on a counter.')
      else if (!canStand(standAt(i, 1, 0.3))) say(i, 'Nobody can stand at ' + called(i) + ': there is no room behind it.')
    }
    if (i.kind === 'coldRoom' && coldRoomOf(i).open && !i.lean && !i.tip && !canStand(doorOf(i, 0.45))) say(i, 'Nobody can get to the door of ' + called(i) + ': something is in front of it.')
    if (i.kind === 'kiosk') {
      const sides = i.options?.sides === 2 ? [1, -1] : [1]
      if (sides.some(s => !canStand(standAt(i, s, 0.5)))) say(i, 'Nobody can stand at ' + called(i) + ': something is in front of its screen.')
    }
  }
  return out
}
