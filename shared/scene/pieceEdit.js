// Changing the shape of a piece of wall (piece.js, docs/RESTAURANT_SCENE.md 33), and
// making one that closes the gap beside a wall that leans. As in edit.js every change
// gives a new plan, or the same one when it can't be made. Corners are in the
// piece's own frame, in millimetres (pointsOf()).
//
//   movePoint, addPoint, dropPoint, roundPoint(plan, id, i, ...), bowEdge(plan, id, i, bow)   side i runs from corner i to the next
//   gapsOf(plan, wall)          [{ key, label, item }]: what would close a gap at that wall
//   closeGap(plan, wall, key)   { plan, id }
//   fitsOf(plan, piece)         [{ end: 'left' | 'right', pts }]: an end that can be made to follow a leaning wall
//   slantsBy(plan, piece)       the leaning walls it would meet, as lines on its face

import { boxOf, find, turnOf } from './edit.js'
import { frameOf } from './frame.js'
import { fromFront, isWallPiece, pointsOf } from './piece.js'
import { wallById } from './rooms.js'
import { along, areaOf, bowed, crossesItself, far, half, rightWay, roundedOff, sidesOf, toLine } from './shape.js'
import { MAX_POINTS, MAX_THINGS } from './sizes.js'

const round = Math.round
const NEAR = 20        // two corners this near are one, in millimetres
const SMALLEST = 2000  // square millimetres
const HIGHEST = 12000
const share = v => round(v * 1e5) / 1e5

/** A piece with these corners: its box is put round them, and it goes on facing as it does. Null when they make no shape. */
export function withPoints(item, corners) {
  const up = fromFront(item)
  const pts = rightWay(corners.map(p => p.map(round)))
  if (pts.length < 3 || pts.length > MAX_POINTS || crossesItself(pts) || areaOf(pts) < SMALLEST || sidesOf(pts).some(([a, b]) => far(a, b) < 5)) return null
  const [[x1, x2], [y1, y2]] = [0, 1].map(k => [Math.min(...pts.map(p => p[k])), Math.max(...pts.map(p => p[k]))])
  if (x2 - x1 > 20000 || y2 - y1 > (up ? HIGHEST : 20000) || (up && (y1 < 0 || y2 > HIGHEST))) return null
  const f = frameOf(item)
  const [a, b] = [(x1 + x2) / 2, up ? 0 : (y1 + y2) / 2]
  const shape = pts.map(p => [share((p[0] - x1) / (x2 - x1)), share((p[1] - y1) / (y2 - y1))])
  const spot = item.spot.map((v, k) => round(v + f.right[k] * a + f.n[k] * b))
  return { ...item, spot, size: [x2 - x1, up ? item.size[1] : y2 - y1], ...(up ? { z: [y1, y2] } : {}), options: { ...item.options, shape } }
}
function reshape(plan, id, change) {
  const item = find(plan, id)
  const pts = item && change(pointsOf(item))
  const next = pts && withPoints(item, pts)
  return next ? { ...plan, items: plan.items.map(i => (i.id === id ? next : i)) } : plan
}
export const movePoint = (plan, id, i, to) => reshape(plan, id, pts => pts.map((p, k) => (k === i ? to : p)))
/** A corner in the middle of a side: it is corner i + 1. */
export const addPoint = (plan, id, i) => reshape(plan, id, pts => { const [a, b] = sidesOf(pts)[i]; return far(a, b) < 100 ? null : [...pts.slice(0, i + 1), along(a, b, 0.5), ...pts.slice(i + 1)] })
export const dropPoint = (plan, id, i) => reshape(plan, id, pts => (pts.length > 3 ? pts.filter((_, k) => k !== i) : null))
export const roundPoint = (plan, id, i, radius) => reshape(plan, id, pts => { const arc = roundedOff(pts, i, radius); return arc && [...pts.slice(0, i), ...arc, ...pts.slice(i + 1)] })
export const bowEdge = (plan, id, i, bow) => reshape(plan, id, pts => { const arc = bowed(...sidesOf(pts)[i], bow, 200); return arc && [...pts.slice(0, i), ...arc.slice(0, -1), ...pts.slice(i + 1)] })
export const setPoints = (plan, id, pts) => reshape(plan, id, () => pts)
/** Seen from the other side: its left is its right. */
export const flipped = (plan, id) => reshape(plan, id, pts => pts.map(([a, b]) => [-a, b]))

// ── Beside a wall that leans ─────────────────────────────────────

const thickOf = w => Math.min(500, Math.max(50, w.thick || 100))
const heights = w => w.z || [0, 2600]
const leansOut = w => !!w.lean && w.lean.some(p => Math.hypot(...p) > NEAR)
const plus = (p, v, by = 1) => [p[0] + v[0] * by, p[1] + v[1] * by]
/** The way a wall looks out: its inside is on the right of its line. */
function outOf({ line: [a, b] }) { const l = far(a, b) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l] }
/** A leaning wall's inside face at a height, as a line on the plan. */
function lineAt(w, z) { const [lo, hi] = heights(w); const k = (z - lo) / (hi - lo || 1); return w.line.map((p, e) => plus(p, w.lean[e], k)) }

/** A piece standing on the plan: `right` is the way its corners' first number runs from `from`. */
function standing(like, level, from, right, pts, thick) {
  const item = { kind: 'wallPiece', name: 'Wall piece', level, spot: from, size: [1, round(thick)], z: [0, 1], faces: turnOf(Math.atan2(-right[1], right[0]) * 180 / Math.PI), options: { from: 'front', ...like } }
  return withPoints(item, pts.filter((p, i) => far(p, pts[(i + 1) % pts.length]) >= 5))
}
const dress = w => Object.fromEntries(['finish', 'band', 'foot'].filter(k => w?.[k] != null).map(k => [k, w[k]]))

/** What a gap at a spot is closed with: what the upright wall nearest to it is made of. */
function besideOf(plan, level, at) {
  const near = plan.walls.filter(w => w.level === level && !leansOut(w) && w.finish !== 'glass').map(w => ({ w, far: toLine(at, w.line).far })).sort((a, b) => a.far - b.far)[0]
  return near?.far < 800 ? dress(near.w) : { finish: 'cream' }
}

/** Another leaning wall that goes on from this one's end, over it: how high it starts. */
function goesOnFrom(walls, w, e) {
  const [lo, hi] = heights(w)
  return Math.min(hi, ...walls.filter(v => v !== w && heights(v)[0] > lo + 100 && heights(v)[0] < hi - 50 && v.line.some(p => far(p, lineAt(w, heights(v)[0])[e]) < 80)).map(v => heights(v)[0]))
}

/** At an end of a leaning wall, square to it: from straight up over its foot out to where it leans. Nothing at the foot, widest at the top. */
function endGap(plan, walls, w, e) {
  const l = w.lean[e]
  const long = Math.hypot(...l)
  if (long < NEAR) return null
  const foot = w.line[e]
  const [lo, hi] = heights(w)
  // Another leans beside it there, as at a corner or over a door: no gap.
  if (walls.some(v => { const [vl, vh] = heights(v); const top = Math.min(hi, vh); return v !== w && vl < lo + 50 && top > lo + 100 && [0, 1].some(k => [lo, top].every(z => far(lineAt(v, z)[k], lineAt(w, z)[e]) < 80)) })) return null
  const top = goesOnFrom(walls, w, e)
  const u = l.map(v => v / long)
  const o = outOf(w)
  // As thick as the wall where it is cut, a little less, so that it doesn't show through its face.
  const s = (o[0] * u[0] + o[1] * u[1]) * thickOf(w) * 0.9
  const [a, b] = [Math.min(0, s), Math.max(0, s)]
  const go = long * (top - lo) / (hi - lo)
  return standing(besideOf(plan, w.level, foot), w.level, foot, u, [[a, lo], [b, lo], [b + go, top], [a, top]], 100)
}

/** Under a leaning wall that starts over a door: the flat piece from its foot back to the line of the walls beside it. */
function underGap(plan, walls, w) {
  const [lo] = heights(w)
  const feet = [0, 1].map(e => { for (const v of walls) { const [l, h] = heights(v); if (v === w || l >= lo || h < lo) continue; const at = lineAt(v, lo); const k = [0, 1].find(i => far(at[i], w.line[e]) < 80); if (k != null) return v.line[k] } return null })
  if (feet.some(p => !p) || feet.every((p, e) => far(p, w.line[e]) < NEAR)) return null
  const o = outOf(w)
  const pts = [...w.line.map(p => plus(p, o, thickOf(w) * 0.9)), feet[1], feet[0]]
  const mid = along(...w.line, 0.5)
  const r = Math.atan2(-o[0], -o[1])
  const f = { right: [Math.cos(r), -Math.sin(r)], n: [Math.sin(r), Math.cos(r)] }
  const own = pts.map(p => { const d = plus(p, mid, -1); return [d[0] * f.right[0] + d[1] * f.right[1], d[0] * f.n[0] + d[1] * f.n[1]] })
  return withPoints({ kind: 'wallPiece', name: 'Wall piece', level: w.level, spot: mid, size: [1, 1], z: [lo - 52, lo - 2], faces: turnOf(r * 180 / Math.PI), options: { from: 'above', ...dress({ ...besideOf(plan, w.level, feet[0]), band: null, foot: null }) } }, own)
}

/** The leaning walls that go on over an opening from an end of this one. */
const overOf = (walls, w) => walls.filter(v => { const [l] = heights(v); const [lo, hi] = heights(w); return v !== w && l > lo + 100 && l < hi - 50 && v.line.some(p => lineAt(w, l).some(q => far(p, q) < 80)) })

/** How far along `d` from a spot a leaning wall is at two heights: { at: [low, high], past }, or null where it isn't met. `past`: how much further its middle is. */
function reaches(w, from, d, [zl, zh]) {
  const at = [zl, zh].map(z => {
    const [a, b] = lineAt(w, z)
    const e = [b[0] - a[0], b[1] - a[1]]
    const det = d[0] * e[1] - d[1] * e[0]
    if (Math.abs(det) < 0.2 * Math.hypot(...e)) return null // nearly along it
    const c = [a[0] - from[0], a[1] - from[1]]
    const t = (c[0] * d[1] - c[1] * d[0]) / det
    return t > -0.03 && t < 1.03 ? (c[0] * e[1] - c[1] * e[0]) / det : null
  })
  const o = outOf(w)
  return at.some(v => v == null) ? null : { at, past: thickOf(w) * 0.45 / Math.max(0.2, Math.abs(d[0] * o[0] + d[1] * o[1])) }
}
const overlap = (a, b) => [Math.max(a[0], b[0]), Math.min(a[1], b[1])]
/** The leaning wall that is met first going `d` from a spot: { wall, z, at, past }. */
function metBy(walls, from, d, z, most) {
  const all = walls.flatMap(w => { const both = overlap(z, heights(w)); const r = both[1] - both[0] > 100 && reaches(w, from, d, both); return r && Math.min(...r.at) < most && Math.max(...r.at) > -most ? [{ wall: w, z: both, ...r }] : [] })
  return all.sort((a, b) => Math.abs(Math.min(...a.at)) - Math.abs(Math.min(...b.at)))[0] || null
}

/** From an upright wall's end on to the leaning wall it stops before. */
function alongGap(walls, w, e) {
  const [far1, here] = [w.line[1 - e], w.line[e]]
  const l = far(far1, here) || 1
  const d = [(here[0] - far1[0]) / l, (here[1] - far1[1]) / l]
  const from = plus(here, outOf(w), thickOf(w) / 2)
  const met = metBy(walls, from, d, heights(w), 600)
  if (!met || Math.max(...met.at) < NEAR) return null
  const [[zl, zh], [x1, x2]] = [met.z, met.at.map(v => v + met.past)]
  // No more than what is on past its end.
  const pts = half([[0, zl], [0, zh], [x2, zh], [x1, zl]].filter(([x, z]) => x || (z === zl ? x1 > 0 : x2 > 0)), [0, 1], [0, 0], 1) || null
  return pts && standing(dress(w), w.level, from, d, pts, thickOf(w))
}

/** What would close a gap at a wall, each with what it is called on the page. None for one that is there already. */
export function gapsOf(plan, wall) {
  const w = wallById(plan, wall)
  if (!w) return []
  const walls = plan.walls.filter(v => v.level === w.level && leansOut(v))
  const ends = ['left', 'right'] // as seen from inside
  const all = leansOut(w)
    ? [...ends.map((side, e) => ({ key: side, label: `At its ${side} end`, item: endGap(plan, walls, w, e) })), { key: 'under', label: 'Under it', item: underGap(plan, walls, w) }, { key: 'over', label: 'Over the opening beside it', item: overOf(walls, w).map(v => underGap(plan, walls, v)).find(Boolean) }]
    : ends.map((side, e) => ({ key: side, label: `From its ${side} end to the leaning wall`, item: alongGap(walls, w, e) }))
  const there = g => plan.items.some(i => isWallPiece(i) && i.level === w.level && far(i.spot, g.item.spot) < 120 && i.z[0] < g.item.z[1] && i.z[1] > g.item.z[0])
  return all.filter(g => g.item && !there(g))
}
export function closeGap(plan, wall, key) {
  const gap = gapsOf(plan, wall).find(g => g.key === key)
  if (!gap || plan.items.length >= MAX_THINGS) return { plan, id: null }
  const [ids, names] = ['id', 'name'].map(k => new Set(plan.items.map(i => i[k])))
  let n = 1
  while (ids.has('wall-piece-' + n) || names.has('Wall piece ' + n)) n += 1
  const id = 'wall-piece-' + n
  return { plan: { ...plan, items: [...plan.items, { id, ...gap.item, name: 'Wall piece ' + n }] }, id }
}

// ── An end of a piece that follows a leaning wall ────────────────

const SIDES = { left: -1, right: 1 }
function metAt(plan, item, sign, most) {
  const { right } = frameOf(item)
  const met = metBy(plan.walls.filter(v => v.level === item.level && leansOut(v)), boxOf(item).mid, right.map(v => v * sign), item.z, most)
  return met && Math.max(...met.at) > 0 ? met : null // else it is the other end's
}
/** Which ends of a piece drawn from its front can be brought to a leaning wall, with its corners then. */
export function fitsOf(plan, item) {
  if (!isWallPiece(item) || !fromFront(item) || item.lean || item.tip) return []
  const pts = pointsOf(item)
  return Object.entries(SIDES).flatMap(([end, sign]) => {
    const met = metAt(plan, item, sign, item.size[0] / 2 + 3000)
    if (!met) return []
    // The side that looks that way the most and is furthest out.
    const mid = ([a, b]) => (a[0] + b[0]) / 2 * sign
    const ups = sidesOf(pts).map((s, i) => ({ s, i })).filter(({ s: [a, b] }) => (a[1] - b[1]) * sign * -1 > 0.3 * far(a, b))
    if (!ups.length) return []
    const { i } = ups.reduce((p, q) => (mid(q.s) > mid(p.s) ? q : p))
    const k = (i + 1) % pts.length
    const at = z => { const [[zl, zh], [x1, x2]] = [met.z, met.at]; return (x1 + (x2 - x1) * (z - zl) / (zh - zl) + met.past) * sign }
    const next = pts.map((p, n) => (n === i || n === k ? [round(at(p[1])), p[1]] : p))
    return next.every((p, n) => far(p, pts[n]) < 5) || !withPoints(item, next) ? [] : [{ end, pts: next }]
  })
}
/** The leaning walls left and right of a piece, each as a line on its face: [[across, up], [across, up]]. */
export const slantsBy = (plan, item) => Object.values(SIDES).flatMap(sign => { const met = metAt(plan, item, sign, item.size[0] / 2 + 1500); return met ? [met.at.map((x, k) => [x * sign, met.z[k]])] : [] })
