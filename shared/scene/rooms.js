// Changing the rooms and walls of a floor plan (docs/RESTAURANT_SCENE.md 12),
// for the store designer. As in edit.js every change gives a new plan, in the
// plan's own millimetres, and leaves the old one alone.
//
// A wall is a line of its own. One that lies on a side of a room goes with that
// side, and so does what hangs on it; corners that rooms share move together.
//
//   outlineOf(shape, { wide, deep, corners })     a room's outline to start from
//   addRoom(plan, level, outline, { at, floor, finish })   { plan, id }
//   moveCorner, addCorner, removeCorner, roundCorner(plan, room, i, ...)
//   moveSide, longSide, turnSide, bowSide(plan, room, i, ...)     side i runs from corner i to the next
//   moveRoom, changeRoom, removeRoom
//   addWall, moveWall, moveWallEnd, changeWall, splitWall, removeWall, wallOff
//   roomProblems(plan)

import { footprintOf, frameOf } from './frame.js'
import { levelOf } from './levels.js'
import { CUTS, onLevel } from './floor.js'
import { along, areaOf, crossesItself, cutOut, far, inside, rightWay, sidesOf, toLine } from './shape.js'
import { MAX_CORNERS, MAX_ROOMS, MAX_WALLS, holds } from './sizes.js'
import { standsOn } from './things.js'

export const ROOM_SHAPES = [
  { value: 'rect', label: 'Rectangle' }, { value: 'l', label: 'L shape' }, { value: 't', label: 'T shape' }, { value: 'u', label: 'U shape' },
  { value: 'wedge', label: 'Wedge' }, { value: 'many', label: 'Many sides' }, { value: 'round', label: 'Round' },
]
export const WIDEST = 40000
const EDGE = 300 // floor kept round the rooms in the plan's view
const ON = 12    // a wall this near a side lies on it
const SAME = 6   // two corners this near are one
const HUNG = 420 // a thing on a wall is this near its line
const PIECE = 500 // the length of a curve's pieces

const round = Math.round
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const whole = p => p.map(round)
const same = (a, b) => far(a, b) <= SAME
export const roomOf = (plan, id) => plan.rooms.find(r => r.id === id) || null
export const wallById = (plan, id) => plan.walls.find(w => w.id === id) || null
const nextId = (list, stem) => { const ids = new Set(list.map(i => i.id)); let n = 1; while (ids.has(stem + '-' + n)) n += 1; return stem + '-' + n }
const on = (plan, level) => plan.rooms.filter(r => r.level === level)

export function outlineOf(shape, { wide, deep, corners = 6 }) {
  const [w, d] = [wide, deep]
  const ring = n => Array.from({ length: n }, (_, i) => { const a = (i + 0.5) / n * Math.PI * 2; return [w / 2 + Math.sin(a) * w / 2, d / 2 - Math.cos(a) * d / 2] })
  const made = {
    rect: () => [[0, 0], [w, 0], [w, d], [0, d]],
    l: () => [[0, 0], [w * 0.5, 0], [w * 0.5, d * 0.5], [w, d * 0.5], [w, d], [0, d]],
    t: () => [[0, 0], [w, 0], [w, d * 0.45], [w * 0.68, d * 0.45], [w * 0.68, d], [w * 0.32, d], [w * 0.32, d * 0.45], [0, d * 0.45]],
    u: () => [[0, 0], [w * 0.33, 0], [w * 0.33, d * 0.55], [w * 0.67, d * 0.55], [w * 0.67, 0], [w, 0], [w, d], [0, d]],
    wedge: () => [[w * 0.3, 0], [w, 0], [w, d], [0, d]],
    many: () => ring(clamp(corners, 3, 24)),
    round: () => ring(24),
  }[shape]()
  return rightWay(made.map(whole))
}

/** The view fitted round the rooms of every level; null when they are further apart, or more, than a plan may have. */
function settled(plan) {
  if (!holds(plan)) return null
  const pts = [...plan.rooms.flatMap(r => r.outline), ...plan.walls.flatMap(w => w.line)]
  const [xs, ys] = [0, 1].map(k => pts.map(p => p[k]))
  const view = [Math.min(...xs) - EDGE, Math.min(...ys) - EDGE, Math.max(...xs) + EDGE, Math.max(...ys) + EDGE]
  if (view[2] - view[0] > WIDEST || view[3] - view[1] > WIDEST) return null
  // Never less than a metre, however small the only room is.
  return { ...plan, view: [view[0], view[1], Math.max(view[2], view[0] + 1000), Math.max(view[3], view[1] + 1000)] }
}
const swapRooms = (plan, change) => ({ ...plan, rooms: plan.rooms.map(change) })

// ── What goes with a side ────────────────────────────────────────

/** Where a wall lies along a side, as two shares of its length; null when it lies elsewhere. */
function liesOn(line, side) {
  const long = far(...side)
  if (long < 1) return null
  const at = line.map(p => {
    const t = ((p[0] - side[0][0]) * (side[1][0] - side[0][0]) + (p[1] - side[0][1]) * (side[1][1] - side[0][1])) / long ** 2
    return far(along(...side, t), p) <= ON && t > -ON / long && t < 1 + ON / long ? t : null
  })
  return at.every(t => t != null) ? at : null
}
const angleOf = ([a, b]) => Math.atan2(b[1] - a[1], b[0] - a[0])

/**
 * Sides that went somewhere else: `moved` is [{ from: [a, b], to: [a, b] }], or `to` a
 * list of corners when a side became several. Takes the walls on them and what hangs
 * there along.
 */
function follow(plan, level, moved) {
  const ids = new Set(plan.walls.map(w => w.id))
  const fresh = id => { let n = 1; while (ids.has(id + '-' + n)) n += 1; ids.add(id + '-' + n); return id + '-' + n }
  // Each side's new course, by how far along it one is.
  const courses = moved.filter(m => far(...m.from) > 1).map(m => {
    const total = m.to.slice(1).reduce((n, p, i) => n + far(m.to[i], p), 0) || 1
    let run = 0
    return { from: m.from, pieces: m.to.slice(1).map((p, i) => { const long = far(m.to[i], p); const piece = { line: [m.to[i], p], t1: run / total, t2: (run + long) / total }; run += long; return piece }) }
  })
  const course = line => { for (const c of courses) { const t = liesOn(line, c.from); if (t) return { c, t } } return null }
  const walls = plan.walls.flatMap(w => {
    const hit = w.level === level && course(w.line)
    if (!hit) return [w]
    const { c, t: [t1, t2] } = hit
    const [lo, hi, back] = t1 <= t2 ? [clamp(t1, 0, 1), clamp(t2, 0, 1), false] : [clamp(t2, 0, 1), clamp(t1, 0, 1), true]
    const parts = c.pieces.flatMap(p => {
      const [a, b] = [Math.max(lo, p.t1), Math.min(hi, p.t2)]
      if (b - a < 1e-6) return []
      const at = [a, b].map(t => whole(along(...p.line, (t - p.t1) / (p.t2 - p.t1 || 1))))
      if (same(...at)) return []
      // How much of the wall this is, along it.
      const part = [a, b].map(t => (t - t1) / (t2 - t1 || 1))
      return [{ line: back ? at.reverse() : at, part: back ? part.reverse() : part }]
    })
    return parts.map(({ line, part }, i) => ({ ...w, id: i ? fresh(w.id) : w.id, line, ...leanOn(w, line, part) }))
  })
  const items = plan.items.map(i => {
    if (i.level !== level || !(standsOn(i) === 'wall' || CUTS.has(i.kind))) return i
    const f = frameOf(i)
    const mid = f.mid.map(v => v * 1000)
    for (const { from, pieces } of courses) {
      const a = angleOf(from)
      const { far: off, t } = toLine(mid, from)
      const n = [-Math.sin(a), Math.cos(a)]
      if (off > HUNG || t <= 0 || t >= 1 || Math.abs(f.n[0] * n[0] + f.n[1] * n[1]) < 0.97) continue
      const p = pieces.find(x => t <= x.t2) || pieces.at(-1)
      const long = far(...p.line)
      const half = Math.min(f.size[0] * 500, long / 2) / (long || 1)
      const at = along(...p.line, clamp((t - p.t1) / (p.t2 - p.t1 || 1), half, 1 - half))
      const b = angleOf(p.line)
      const out = (mid[0] - from[0][0]) * n[0] + (mid[1] - from[0][1]) * n[1]
      const spot = whole([at[0] - Math.sin(b) * out, at[1] + Math.cos(b) * out])
      if (same(spot, mid) && Math.abs(a - b) < 1e-4) return i
      // It turns with its wall; y runs down the sheet, so a turn of the line is one the other way for what looks out from it.
      const was = Math.atan2(f.n[0], f.n[1]) * 180 / Math.PI
      const faces = ((round((was - (b - a) * 180 / Math.PI) * 10) / 10) % 360 + 360) % 360
      const { at: _, outline: __, ...rest } = i
      return { ...rest, spot, size: f.size.map(v => round(v * 1000)), faces: { 0: 'south', 90: 'east', 180: 'north', 270: 'west' }[faces] ?? faces }
    }
    return i
  })
  return { ...plan, walls, items }
}

/** How a wall leans once it runs along `line`, or for a `part` of it (0 to 1 along it): it goes on leaning to the same side of itself. */
function leanOn(wall, line, part = [0, 1]) {
  if (!wall.lean) return {}
  const turn = angleOf(line) - angleOf(wall.line)
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  return { lean: part.map(t => { const [x, y] = along(...wall.lean, t); return whole([x * c - y * s, x * s + y * c]) }) }
}

/** Walls end to end in one line that look the same are one wall again. */
function joined(plan, level) {
  let walls = plan.walls
  const key = w => JSON.stringify([w.z, w.finish, w.thick, w.inner, w.band, w.foot, w.lean && w.id])
  for (let again = true; again;) {
    again = false
    outer: for (const w of walls) for (const v of walls) {
      if (w === v || w.level !== level || v.level !== level || key(w) !== key(v) || !same(w.line[1], v.line[0])) continue
      if (Math.abs(Math.sin(angleOf(w.line) - angleOf(v.line))) > 0.002 || Math.cos(angleOf(w.line) - angleOf(v.line)) < 0) continue
      walls = walls.filter(x => x !== v).map(x => (x === w ? { ...w, line: [w.line[0], v.line[1]] } : x))
      again = true
      break outer
    }
  }
  return walls === plan.walls ? plan : { ...plan, walls }
}

/** Corners put somewhere else, in every room of the level that has them: `to` gives a corner's new place, or null. */
function moveCorners(plan, level, to) {
  const moved = []
  const next = swapRooms(plan, r => {
    if (r.level !== level) return r
    const outline = r.outline.map(p => { const q = to(p); return q ? whole(q) : p })
    if (outline.every((p, i) => p === r.outline[i])) return r
    sidesOf(r.outline).forEach(([a, b], i) => { const t = sidesOf(outline)[i]; if (t[0] !== a || t[1] !== b) moved.push({ from: [a, b], to: t }) })
    return { ...r, outline }
  })
  return moved.length ? settled(follow(next, level, moved)) || plan : plan
}

// ── Rooms ────────────────────────────────────────────────────────

const wallOn = (plan, level, line, more) => ({ id: nextId(plan.walls, 'wall'), level, line: line.map(whole), z: [0, levelOf(plan, level).high], finish: 'cream', ...more })

/** A room with a wall along each side, `at` the left top of the space round it, or beside the rooms there are. */
export function addRoom(plan, level, outline, { at = null, floor = 'stone', finish = 'cream', name = null } = {}) {
  if (plan.rooms.length >= MAX_ROOMS) return { plan, id: null }
  const here = on(plan, level).flatMap(r => r.outline)
  const low = [0, 1].map(k => Math.min(...outline.map(p => p[k])))
  const to = at || (here.length ? [Math.max(...here.map(p => p[0])), Math.min(...here.map(p => p[1]))] : low)
  const pts = rightWay(outline.map(p => whole([p[0] - low[0] + to[0], p[1] - low[1] + to[1]])))
  const id = nextId(plan.rooms, 'room')
  let next = { ...plan, rooms: [...plan.rooms, { id, level, ...(name ? { name } : {}), floor, outline: pts }] }
  for (const line of sidesOf(pts)) next = { ...next, walls: [...next.walls, wallOn(next, level, line, { finish })] }
  const made = settled(next)
  return made ? { plan: made, id } : { plan, id: null }
}

export const changeRoom = (plan, id, patch) => swapRooms(plan, r => (r.id === id ? { ...r, ...patch } : r))

export function moveCorner(plan, id, i, to) {
  const room = roomOf(plan, id)
  const was = room.outline[i]
  return moveCorners(plan, room.level, p => (same(p, was) ? to : null))
}

/** A new corner in the middle of a side, or at a spot on it, in every room that has the side. */
export function addCorner(plan, id, i, at = null) {
  const room = roomOf(plan, id)
  const side = sidesOf(room.outline)[i]
  if (room.outline.length >= MAX_CORNERS || far(...side) < 200) return plan
  const p = whole(at ? along(...side, clamp(toLine(at, side).t, 0.05, 0.95)) : along(...side, 0.5))
  const next = swapRooms(plan, r => {
    if (r.level !== room.level) return r
    const k = sidesOf(r.outline).findIndex(([a, b]) => (same(a, side[0]) && same(b, side[1])) || (same(a, side[1]) && same(b, side[0])))
    return k < 0 ? r : { ...r, outline: [...r.outline.slice(0, k + 1), p, ...r.outline.slice(k + 1)] }
  })
  return settled(follow(next, room.level, [{ from: side, to: [side[0], p, side[1]] }])) || plan
}

export function removeCorner(plan, id, i) {
  const room = roomOf(plan, id)
  const n = room.outline.length
  const [a, b, c] = [-1, 0, 1].map(k => room.outline[(i + k + n) % n])
  const rooms = on(plan, room.level).filter(r => r.outline.some(p => same(p, b)))
  // Two corners put in one spot: one of them goes, and every side stays where it is.
  if (same(a, b) || same(b, c)) {
    const outline = room.outline.filter((_, k) => k !== i)
    return outline.length < 3 ? plan : swapRooms(plan, r => (r === room ? { ...r, outline } : r))
  }
  if (rooms.some(r => r.outline.filter(p => !same(p, b)).length < 3)) return plan
  const next = swapRooms(plan, r => (rooms.includes(r) ? { ...r, outline: r.outline.filter(p => !same(p, b)) } : r))
  const share = far(a, b) / (far(a, b) + far(b, c) || 1)
  const m = along(a, c, share)
  return settled(joined(follow(next, room.level, [{ from: [a, b], to: [a, m] }, { from: [b, c], to: [m, c] }]), room.level)) || plan
}

/** A corner rounded off by a radius, as far as its sides are long enough. */
export function roundCorner(plan, id, i, radius) {
  const room = roomOf(plan, id)
  const n = room.outline.length
  const [a, b, c] = [-1, 0, 1].map(k => room.outline[(i + k + n) % n])
  const [p, q] = [a, c].map(e => { const l = far(b, e) || 1; return [(e[0] - b[0]) / l, (e[1] - b[1]) / l] })
  const half = Math.acos(clamp(p[0] * q[0] + p[1] * q[1], -1, 1)) / 2
  if (half > 1.55 || half < 0.05) return plan
  const cut = Math.min(radius / Math.tan(half), far(a, b) * 0.48, far(b, c) * 0.48)
  const r = cut * Math.tan(half)
  if (cut < 50) return plan
  const mid = [p[0] + q[0], p[1] + q[1]]
  const l = Math.hypot(...mid)
  const centre = [b[0] + mid[0] / l * r / Math.sin(half), b[1] + mid[1] / l * r / Math.sin(half)]
  const [from, to] = [p, q].map(v => [b[0] + v[0] * cut, b[1] + v[1] * cut])
  const start = Math.atan2(from[1] - centre[1], from[0] - centre[0])
  const end = Math.atan2(to[1] - centre[1], to[0] - centre[0])
  const turn = Math.atan2(Math.sin(end - start), Math.cos(end - start))
  const pieces = clamp(Math.ceil(Math.abs(turn) / (Math.PI / 12)), 2, 12)
  if (n + pieces > MAX_CORNERS) return plan
  const arc = Array.from({ length: pieces + 1 }, (_, k) => whole([centre[0] + Math.cos(start + turn * k / pieces) * r, centre[1] + Math.sin(start + turn * k / pieces) * r]))
  let next = swapRooms(plan, x => (x.id === id ? { ...x, outline: [...x.outline.slice(0, i), ...arc, ...x.outline.slice(i + 1)] } : x))
  // The walls that met at the corner end where the curve starts, and go round it as they were.
  const own = plan.walls.filter(w => w.level === room.level && liesOn(w.line, [a, b]) && w.line.some(v => same(v, b)))
  next = follow(next, room.level, [{ from: [a, b], to: [a, arc[0]] }, { from: [b, c], to: [arc.at(-1), c] }])
  for (const w of own) for (const line of arc.slice(1).map((v, k) => [arc[k], v])) next = { ...next, walls: [...next.walls, { ...w, id: nextId(next.walls, 'wall'), line }] }
  return settled(next) || plan
}

/** A side bowed out by `bow` (in, under 0) at its middle, in every room that has it. */
export function bowSide(plan, id, i, bow) {
  const room = roomOf(plan, id)
  const [a, b] = sidesOf(room.outline)[i]
  const long = far(a, b)
  const h = clamp(bow, -long / 2, long / 2)
  if (Math.abs(h) < 20 || long < 300) return plan
  const r = (long * long / 4 + h * h) / (2 * Math.abs(h))
  const half = 2 * Math.atan(2 * Math.abs(h) / long)
  const pieces = 2 * clamp(Math.ceil(half * r / PIECE), 2, 12)
  if (room.outline.length + pieces > MAX_CORNERS) return plan
  const e = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
  const out = [e[1] * Math.sign(h), -e[0] * Math.sign(h)] // away from the room: its inside is on the right
  const m = along(a, b, 0.5)
  const arc = Array.from({ length: pieces + 1 }, (_, k) => {
    if (!k) return a
    if (k === pieces) return b
    const t = -half + 2 * half * k / pieces
    const [x, y] = [Math.sin(t) * r, Math.cos(t) * r - (r - Math.abs(h))]
    return whole([m[0] + e[0] * x + out[0] * y, m[1] + e[1] * x + out[1] * y])
  })
  const next = swapRooms(plan, x => {
    if (x.level !== room.level) return x
    const sides = sidesOf(x.outline)
    const k = sides.findIndex(s => (same(s[0], a) && same(s[1], b)) || (same(s[0], b) && same(s[1], a)))
    if (k < 0) return x
    const inner = (same(sides[k][0], a) ? arc : [...arc].reverse()).slice(1, -1)
    return { ...x, outline: [...x.outline.slice(0, k + 1), ...inner, ...x.outline.slice(k + 1)] }
  })
  return settled(follow(next, room.level, [{ from: [a, b], to: arc }])) || plan
}

/** A side moved out (in, under 0) with its two corners. */
export function moveSide(plan, id, i, by) {
  const room = roomOf(plan, id)
  const [a, b] = sidesOf(room.outline)[i]
  const long = far(a, b) || 1
  const v = [(b[1] - a[1]) / long * by, -(b[0] - a[0]) / long * by]
  return moveCorners(plan, room.level, p => (same(p, a) || same(p, b) ? [p[0] + v[0], p[1] + v[1]] : null))
}

/** A side's length: its first corner stays, and the next side moves with the other, so the angles hold. */
export function longSide(plan, id, i, long) {
  const { outline, level } = roomOf(plan, id)
  const n = outline.length
  const [a, b, c] = [0, 1, 2].map(k => outline[(i + k) % n])
  const was = far(a, b)
  if (was < 1 || long < 50) return plan
  const v = [(b[0] - a[0]) / was * (long - was), (b[1] - a[1]) / was * (long - was)]
  return moveCorners(plan, level, p => (same(p, b) || (n > 3 && same(p, c)) ? [p[0] + v[0], p[1] + v[1]] : null))
}

/** Which way a side runs, in degrees: 0 to the right of the sheet, 90 up it. */
export const slantOf = ([a, b]) => { const d = round(-angleOf([a, b]) * 1800 / Math.PI) / 10; return d < 0 ? d + 360 : d }
/** The angle inside the room at a corner. */
export function insideAngle(outline, i) {
  const n = outline.length
  const [a, b, c] = [-1, 0, 1].map(k => outline[(i + k + n) % n])
  const d = (Math.atan2(a[1] - b[1], a[0] - b[0]) - Math.atan2(c[1] - b[1], c[0] - b[0])) * 180 / Math.PI
  return round((d + 720) % 360 * 10) / 10
}
/** Turns side i about its first corner until the angle inside the room there is `angle`. */
export function turnSide(plan, id, i, angle) {
  const { outline, level } = roomOf(plan, id)
  const n = outline.length
  const [a, b] = [outline[i], outline[(i + 1) % n]]
  const by = (insideAngle(outline, i) - clamp(angle, 5, 355)) * Math.PI / 180
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  return moveCorners(plan, level, p => (same(p, b) ? [a[0] + dx * Math.cos(by) - dy * Math.sin(by), a[1] + dx * Math.sin(by) + dy * Math.cos(by)] : null))
}

/** The walls that are this room's: along its sides the way it goes round, and those standing in it. */
export function wallsOf(plan, room) {
  const sides = sidesOf(room.outline)
  const others = on(plan, room.level).filter(r => r !== room && r.id !== room.id)
  return plan.walls.filter(w => {
    if (w.level !== room.level) return false
    const side = sides.map(s => liesOn(w.line, s)).find(Boolean)
    if (side) return side[0] < side[1] || !others.some(r => sidesOf(r.outline).some(s => liesOn(w.line, s)))
    // The middle of a longer wall of the room beside it is on this one's edge, and that is not standing in it.
    return inside(room.outline, along(...w.line, 0.5)) && !others.some(r => sidesOf(r.outline).some(s => liesOn(w.line, s)))
  })
}
/** The things in a room: `within` it, and what hangs on its walls. Stairs and lifts stay where they are. */
export function thingsIn(plan, room) {
  const walls = wallsOf(plan, room)
  return plan.items.filter(i => {
    if (i.level !== room.level || i.joins) return false
    const f = frameOf(i)
    const mid = f.mid.map(v => v * 1000)
    if (inside(room.outline, mid)) return true
    return (standsOn(i) === 'wall' || CUTS.has(i.kind)) && walls.some(w => toLine(mid, w.line).far < HUNG)
  })
}
const shift = (item, by) => {
  const p = v => whole(by(v))
  if (item.at) { const [a, b] = [p(item.at.slice(0, 2)), p(item.at.slice(2))]; return { ...item, at: [...a, ...b] } }
  return { ...item, ...(item.spot ? { spot: p(item.spot) } : {}), ...(item.outline ? { outline: item.outline.map(p) } : {}), ...(item.options?.base ? { options: { ...item.options, base: { ...item.options.base, spot: p(item.options.base.spot) } } } : {}) }
}
/** A room with its walls and what is in it. Rooms beside it stay. */
export function moveRoom(plan, id, by) {
  const room = roomOf(plan, id)
  const [walls, things] = [new Set(wallsOf(plan, room)), new Set(thingsIn(plan, room))]
  const to = ([x, y]) => [round(x + by[0]), round(y + by[1])]
  return settled({
    ...plan, rooms: plan.rooms.map(r => (r === room ? { ...r, outline: r.outline.map(to), ...(r.zones ? { zones: r.zones.map(z => ({ ...z, outline: z.outline.map(to) })) } : {}) } : r)),
    walls: plan.walls.map(w => (walls.has(w) ? { ...w, line: w.line.map(to) } : w)),
    items: plan.items.map(i => (things.has(i) ? shift(i, to) : i)),
  }) || plan
}
/** Takes a room off with its walls and what is in it. The last room of a plan stays. */
export function removeRoom(plan, id) {
  const room = roomOf(plan, id)
  if (plan.rooms.length < 2) return plan
  const [walls, things] = [new Set(wallsOf(plan, room)), new Set(thingsIn(plan, room))]
  const gone = new Set([...things].map(i => i.id))
  const cooks = plan.spots?.cooks?.map(r => r.filter(x => !gone.has(x))).filter(r => r.length)
  return settled({ ...plan, rooms: plan.rooms.filter(r => r !== room), walls: plan.walls.filter(w => !walls.has(w)), items: plan.items.filter(i => !things.has(i)), ...(cooks ? { spots: { ...plan.spots, cooks } } : {}) }) || plan
}

// ── Walls ────────────────────────────────────────────────────────

/** A wall standing in a room, seen from both sides. */
export function addWall(plan, level, line) {
  if (plan.walls.length >= MAX_WALLS) return { plan, id: null }
  const wall = wallOn(plan, level, line, { inner: true, thick: 100 })
  const made = settled({ ...plan, walls: [...plan.walls, wall] })
  return made ? { plan: made, id: wall.id } : { plan, id: null }
}
/** The wall a side of a room hasn't got. */
export function wallOff(plan, id, i) {
  const room = roomOf(plan, id)
  if (plan.walls.length >= MAX_WALLS) return { plan, id: null }
  const like = wallsOf(plan, room).find(w => !w.inner)
  const wall = wallOn(plan, room.level, sidesOf(room.outline)[i], like ? { finish: like.finish, z: like.z, ...(like.band ? { band: like.band } : {}), ...(like.foot ? { foot: like.foot } : {}) } : {})
  return { plan: { ...plan, walls: [...plan.walls, wall] }, id: wall.id }
}
/** A room's own walls on one of its sides. */
export const wallsAlong = (plan, id, i) => { const room = roomOf(plan, id); const side = sidesOf(room.outline)[i]; return wallsOf(plan, room).filter(w => liesOn(w.line, side)) }
export const changeWall = (plan, id, patch) => ({ ...plan, walls: plan.walls.map(w => (w.id === id ? { ...w, ...patch } : w)) })
export const removeWall = (plan, id) => settled({ ...plan, walls: plan.walls.filter(w => w.id !== id) }) || plan
/** One end of a wall somewhere else, with what hangs on it. */
export function moveWallEnd(plan, id, end, to) {
  const wall = wallById(plan, id)
  const line = wall.line.map((p, i) => (i === end ? whole(to) : p))
  if (far(...line) < 100) return plan
  const next = follow({ ...plan, walls: plan.walls.filter(w => w.id !== id) }, wall.level, [{ from: wall.line, to: line }])
  return settled({ ...next, walls: plan.walls.map(w => (w.id === id ? { ...w, line, ...leanOn(w, line) } : w)) }) || plan
}
export function moveWall(plan, id, by) {
  const wall = wallById(plan, id)
  const line = wall.line.map(p => whole([p[0] + by[0], p[1] + by[1]]))
  const next = follow({ ...plan, walls: plan.walls.filter(w => w.id !== id) }, wall.level, [{ from: wall.line, to: line }])
  return settled({ ...next, walls: plan.walls.map(w => (w.id === id ? { ...w, line } : w)) }) || plan
}
/** Two walls where there was one, so that each can have a finish of its own. */
export function splitWall(plan, id) {
  const wall = wallById(plan, id)
  if (plan.walls.length >= MAX_WALLS || far(...wall.line) < 400) return plan
  const m = whole(along(...wall.line, 0.5))
  return { ...plan, walls: plan.walls.flatMap(w => (w.id === id ? [[w.id, [w.line[0], m], [0, 0.5]], [nextId(plan.walls, 'wall'), [m, w.line[1]], [0.5, 1]]].map(([own, line, part]) => ({ ...w, id: own, line, ...leanOn(w, line, part) })) : [w])) }
}

/** A spot moved onto what is near: a line another corner is in, here or on the level below (not a curve's), else the grid. { at, lines } as moveTo() gives them. */
export function stickTo(plan, level, p, reach, { grid = 50, skip = null, below = null } = {}) {
  const spots = [...on(plan, level), ...(below ? on(plan, below) : [])].flatMap(r => r.outline.filter((_, i) => Math.abs(insideAngle(r.outline, i) - 180) > 25)).concat(plan.walls.filter(w => w.level === level).flatMap(w => w.line)).filter(q => !skip || !same(q, skip))
  const lines = []
  const at = [0, 1].map(k => {
    let best = null
    for (const q of spots) if (Math.abs(q[k] - p[k]) <= reach && (best == null || Math.abs(q[k] - p[k]) < Math.abs(best - p[k]))) best = q[k]
    if (best == null) return round(p[k] / grid) * grid
    lines.push(k ? { y: best } : { x: best })
    return best
  })
  return { at, lines }
}

// ── What is worth a look ─────────────────────────────────────────

/** [{ room | wall | id, level, text }] for every level. */
export function roomProblems(plan) {
  const out = []
  for (const l of plan.levels) {
    const rooms = on(plan, l.id)
    const view = onLevel(plan, l.id)
    const nameOf = r => r.name || (rooms.length > 1 ? 'Room ' + (rooms.indexOf(r) + 1) : 'The room')
    const say = (r, text) => out.push({ room: r.id, level: l.id, text })
    if (!rooms.length) out.push({ level: l.id, text: l.name + ' has no room yet.' })
    rooms.forEach((r, n) => {
      if (crossesItself(r.outline)) return say(r, `${nameOf(r)}'s walls cross each other.`)
      if (areaOf(r.outline) < 1e6) return say(r, `${nameOf(r)} is too small: under a square metre.`)
      if (sidesOf(r.outline).some(s => far(...s) < 30)) say(r, `${nameOf(r)} has two corners in one spot.`)
      const over = rooms.slice(0, n).find(q => !crossesItself(q.outline) && areaOf(r.outline) - cutOut(r.outline, [q.outline]).reduce((s, p) => s + areaOf(p), 0) > 1e5)
      if (over) say(r, `${nameOf(r)} and ${nameOf(over)} lie over each other.`)
      return undefined
    })
    for (const w of view.walls) {
      if (w.inner && !rooms.some(r => inside(r.outline, along(...w.line, 0.5)) || sidesOf(r.outline).some(s => toLine(along(...w.line, 0.5), s).far < 200))) out.push({ wall: w.id, level: l.id, text: 'A wall stands outside the rooms.' })
    }
    for (const i of view.items) {
      if (!CUTS.has(i.kind)) continue
      const f = frameOf(i)
      const mid = f.mid.map(v => v * 1000)
      const near = view.walls.filter(w => toLine(mid, w.line).far < HUNG)
      // Beside a wall already open there, as over sliding doors, it has its place too.
      if (!near.length && !view.walls.some(w => toLine(mid, w.line).far < 1500)) out.push({ id: i.id, level: l.id, text: `${i.name || 'A door'} is not in a wall.` })
      else if (near.length && near.every(w => far(...w.line) < f.size[0] * 1000 - 20 && (w.z?.[0] ?? 0) < 1000)) out.push({ id: i.id, level: l.id, text: `${i.name || 'A door'} is wider than its wall.` })
    }
  }
  return out
}
export const cornersOf = item => footprintOf(item).map(p => p.map(v => v * 1000))
