// A floor plan made from a drawing of the place (docs/RESTAURANT_SCENE.md 22).
// Pepper says what is on a drawing and roughly where, in points of the picture;
// here that becomes millimetres (draftFrom()), its lines are made straight and
// laid on the lines really drawn (onto()), and rooms, walls and things of the
// designer's own list are made of it (planFrom()). Whatever is said, what comes out
// is an ordinary plan that checkPlan() passes. Pure arithmetic.
//
// A draft, in millimetres from the left top of the piece of drawing:
//   { rooms: [{ name, use, corners: [[x, y]] }], walls: [{ line: [[x, y], [x, y]], low }],
//     doors: [{ key, at, wide }], things: [{ key, at, wide, deep, faces, seats }] }

import { onLevel } from './floor.js'
import { groundOf } from './levels.js'
import { barePlan, peopleOn, placeThing } from './edit.js'
import { checkPlan } from './plan.js'
import { addRoom, addWall } from './rooms.js'
import { areaOf, crossesItself, far, rightWay, sidesOf, toLine } from './shape.js'
import { MAX_ROOMS, MAX_THINGS, MAX_WALLS } from './sizes.js'
import { GROUPS } from './things.js'

/** What a room is for, with what its floor starts as. */
export const USES = { guests: 'stone', kitchen: 'kitchen', counter: 'kitchen', toilet: 'kitchen', store: 'kitchen', staff: 'wood', corridor: 'stone', outside: 'dark', other: 'stone' }
const NOT_DRAWN = new Set(['stairs', 'escalator', 'escalators', 'lift', 'food-lift', 'void', 'platform', 'wall-above', 'wall-front', 'radiator', 'air-con', 'air-duct'])
const IN_WALLS = 'Doors, windows and air'
const listed = GROUPS.flatMap(g => g.things.map(t => ({ ...t, group: g.name }))).filter(t => !NOT_DRAWN.has(t.key))
/** What Pepper may name: what goes in a wall, and everything else a drawing shows. */
export const DOORS = listed.filter(t => t.group === IN_WALLS)
export const DRAWN = listed.filter(t => t.group !== IN_WALLS)
const door = new Map(DOORS.map(t => [t.key, t]))
const thing = new Map(DRAWN.map(t => [t.key, t]))

/** What is kept of a drawing under a plan: a JPEG in the address itself, some 1.8 MB at most. */
export const DRAWING_LETTERS = 2_400_000
export const isDrawingPicture = v => typeof v === 'string' && v.length <= DRAWING_LETTERS && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v)

export const WIDEST_DRAWING = 39000 // millimetres either way: what a plan holds
const JOIN = 260       // two lines this near are one: the two faces of a wall
const LOOK = 260       // how far from where it was said a line drawn is looked for
const STRAIGHT = 0.12  // a side this far off (its tangent) is straight up or across
const HANGS = 700      // how near a wall a door must be
const LEAST_ROOM = 4e5 // square millimetres

const round = Math.round
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const list = v => (Array.isArray(v) ? v : [])
const spot = p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])

/** What the model said, in points, as a draft: `mm` one point is, `size` the picture's [width, height] in points. */
export function draftFrom(raw, { mm, size }) {
  const at = p => [0, 1].map(k => round(clamp(p[k], -size[k] * 0.02, size[k] * 1.02) * mm))
  const long = (v, usual) => (Number.isFinite(v) && v > 0 ? clamp(round(v * mm), 20, 20000) : usual ?? null)
  const rooms = list(raw?.rooms).slice(0, MAX_ROOMS).flatMap(r => {
    const corners = list(r?.corners).filter(spot).slice(0, 60).map(at)
    const clear = corners.filter((p, i) => far(p, corners[(i + 1) % corners.length]) > 40)
    return clear.length > 2 && areaOf(clear) > LEAST_ROOM && !crossesItself(clear) ? [{ name: tidy(r.name, 40), use: Object.hasOwn(USES, r.use) ? r.use : 'other', corners: rightWay(clear) }] : []
  })
  const walls = list(raw?.walls).slice(0, 80).flatMap(w => (spot(w?.from) && spot(w?.to) && far(at(w.from), at(w.to)) > 150 ? [{ line: [at(w.from), at(w.to)], low: w.low === true }] : []))
  const doors = list(raw?.doors).slice(0, 80).flatMap(d => (door.has(d?.thing) && spot(d.at) ? [{ key: d.thing, at: at(d.at), wide: long(d.wide) }] : []))
  const things = list(raw?.things).slice(0, MAX_THINGS - 100).flatMap(t => (thing.has(t?.thing) && spot(t.at)
    ? [{ key: t.thing, at: at(t.at), wide: long(t.wide), deep: long(t.deep), faces: straight(t.front), ...(Number.isInteger(t.seats) && t.seats > 0 && thing.get(t.thing).seats ? { seats: Math.min(24, t.seats) } : {}) }] : []))
  return { rooms, walls, doors, things }
}
const tidy = (v, most) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\ud800-\udfff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '')
/** Degrees, one that is nearly square to the sheet made so. */
function straight(d) {
  const v = Number.isFinite(d) ? ((d % 360) + 360) % 360 : 0
  const near = round(v / 90) * 90
  return Math.abs(v - near) <= 8 ? near % 360 : round(v)
}

/**
 * How many millimetres a point of a picture is, [across, down], by a line on it and its real length;
 * with a second line that runs another way each is worked out by itself, as a photo taken at a
 * slant hides how deep things are. Null when the two lengths don't go together.
 */
export function scaleOf([line, long], [other, otherLong] = []) {
  const [dx, dy] = [0, 1].map(k => (line[1][k] - line[0][k]) ** 2)
  if (!(long > 0) || !(dx + dy > 0)) return null
  const one = long / Math.sqrt(dx + dy)
  if (!other || !(otherLong > 0)) return [one, one]
  const [ex, ey] = [0, 1].map(k => (other[1][k] - other[0][k]) ** 2)
  const det = dx * ey - dy * ex
  const [x, y] = [(long ** 2 * ey - dy * otherLong ** 2) / det, (dx * otherLong ** 2 - long ** 2 * ex) / det]
  return x > 0 && y > 0 && x / y < 16 && y / x < 16 ? [Math.sqrt(x), Math.sqrt(y)] : null
}

/** The same draft of a drawing that turns out to be another size: `k` times as large, [across, down]. */
export function scaleDraft(d, [kx, ky]) {
  if (kx === 1 && ky === 1) return d
  const by = v => (v == null ? v : round(v * (kx + ky) / 2))
  const p = v => [round(v[0] * kx), round(v[1] * ky)]
  return {
    rooms: d.rooms.map(r => ({ ...r, corners: r.corners.map(p) })), walls: d.walls.map(w => ({ ...w, line: w.line.map(p) })),
    doors: d.doors.map(x => ({ ...x, at: p(x.at), wide: by(x.wide) })), things: d.things.map(x => ({ ...x, at: p(x.at), wide: by(x.wide), deep: by(x.deep) })),
  }
}

/** A draft as a page may send it back: its shape alone, in numbers. */
export function isDraft(d) {
  const p = v => spot(v) && v.length === 2 && v.every(n => Math.abs(n) < 100000)
  const n = v => v === null || (Number.isFinite(v) && v >= 0 && v <= 100000)
  return !!d && typeof d === 'object' && ['rooms', 'walls', 'doors', 'things'].every(k => Array.isArray(d[k]) && d[k].length <= 400)
    && d.rooms.every(r => typeof r?.name === 'string' && r.name.length <= 40 && Object.hasOwn(USES, r.use) && Array.isArray(r.corners) && r.corners.length <= 60 && r.corners.every(p))
    && d.walls.every(w => Array.isArray(w?.line) && w.line.length === 2 && w.line.every(p))
    && d.doors.every(x => door.has(x?.key) && p(x.at) && n(x.wide)) && d.things.every(x => thing.has(x?.key) && p(x.at) && n(x.wide) && n(x.deep) && Number.isFinite(x.faces))
}

// ── Its lines on the lines that are drawn ────────────────────────

const SQUARE = 48 // points: light is as good as even over this much of a photo
/**
 * How dark a picture is, a number a point from 0 (paper) to 1, as `onto()` takes it. Paper is what
 * most of the picture round it is, so a photo in poor light and white lines on blue do too.
 */
export function inkOf({ width, height, data }, mm) {
  const dark = new Float32Array(width * height)
  for (let i = 0; i < dark.length; i += 1) dark[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255
  for (let y0 = 0; y0 < height; y0 += SQUARE) for (let x0 = 0; x0 < width; x0 += SQUARE) {
    const [x1, y1] = [Math.min(width, x0 + SQUARE), Math.min(height, y0 + SQUARE)]
    const seen = new Uint32Array(64)
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) seen[Math.min(63, Math.floor(dark[y * width + x] * 64))] += 1
    const paper = (seen.indexOf(Math.max(...seen)) + 0.5) / 64
    const far = Math.max(paper, 1 - paper)
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) { const i = y * width + x; dark[i] = Math.min(1, Math.abs(dark[i] - paper) / far) }
  }
  return { width, height, dark, mm }
}
/** How much of some stretches along a straight line at `v` is drawn. axis 0: a line straight up at x = v. */
function drawn(ink, axis, v, spans) {
  const { width, height, dark, mm } = ink
  const at = round(v / mm - 0.5)
  if (at < 0 || at >= (axis ? height : width)) return 0
  let [n, all] = [0, 0]
  for (const [a, b] of spans) {
    const [from, to] = [Math.max(0, round(a / mm)), Math.min((axis ? width : height) - 1, round(b / mm))]
    for (let k = from; k <= to; k += 1) { all += 1; if (dark[axis ? at * width + k : k * width + at] > 0.3) n += 1 }
  }
  return all ? n / all : 0
}
/**
 * Where the wall at `v` really is drawn: the face towards the room, or its middle when there are rooms on
 * both sides (`side` 0; -1 the room is on the low side, 1 on the high). `v` when no line is near.
 */
function wallAt(ink, axis, v, spans, side) {
  const step = ink.mm
  const n = Math.ceil(LOOK / step)
  const seen = Array.from({ length: n * 2 + 1 }, (_, i) => ({ v: v + (i - n) * step, on: 0 }))
  for (const s of seen) s.on = drawn(ink, axis, s.v, spans)
  const most = Math.max(...seen.map(s => s.on))
  if (most < 0.3) return v
  const lines = seen.filter(s => s.on >= Math.max(0.3, most * 0.6))
  const near = lines.reduce((a, b) => (Math.abs(b.v - v) < Math.abs(a.v - v) ? b : a))
  // The other face of the same wall: the next line on, no further than a wall is thick.
  let [lo, hi] = [near.v, near.v]
  for (const s of lines) { if (s.v < lo && near.v - s.v <= 420 && hi - s.v <= 420) lo = s.v; if (s.v > hi && s.v - near.v <= 420 && s.v - lo <= 420) hi = s.v }
  return side < 0 ? lo : side > 0 ? hi : (lo + hi) / 2
}

/** A draft with its nearly straight sides straight, the two faces of one wall in one line, and each line where the drawing (`ink`) has it. */
export function onto(draft, ink = null) {
  // Every corner's x and y is a number that sides share: a side straight up has one x for both its ends.
  const nums = []
  const pts = []
  const add = (p, owner) => { const c = [0, 1].map(k => { nums.push({ v: p[k], up: nums.length, axis: k }); return nums.length - 1 }); pts.push({ c, owner }); return c }
  const top = i => { while (nums[i].up !== i) i = nums[i].up; return i }
  const lines = [] // { axis, i (its number), span, side, long }
  const walk = (corners, closed, owner) => {
    const ids = corners.map(p => add(p, owner))
    corners.forEach((a, i) => {
      const j = (i + 1) % corners.length
      if (!closed && !j) return
      const b = corners[j]
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
      const axis = Math.abs(dx) <= Math.abs(dy) * STRAIGHT ? 0 : Math.abs(dy) <= Math.abs(dx) * STRAIGHT ? 1 : null
      if (axis == null) return
      nums[top(ids[i][axis])].up = top(ids[j][axis])
      // The room is on the right as one walks round it: to the left on the sheet going down, below going to the right.
      lines.push({ axis, i: ids[i][axis], span: axis ? [Math.min(a[0], b[0]), Math.max(a[0], b[0])] : [Math.min(a[1], b[1]), Math.max(a[1], b[1])], side: !closed ? 0 : axis ? Math.sign(dx) : -Math.sign(dy), long: Math.hypot(dx, dy) })
    })
    return ids
  }
  const rooms = draft.rooms.map((r, n) => walk(r.corners, true, n))
  const walls = draft.walls.map(w => walk(w.line, false, null))

  // Numbers that belong together, each where its longest sides say.
  const groups = new Map()
  for (const l of lines) { const k = top(l.i); if (!groups.has(k)) groups.set(k, { axis: l.axis, lines: [] }); groups.get(k).lines.push(l) }
  const mean = ls => ls.reduce((n, l) => n + nums[l.i].v * l.long, 0) / ls.reduce((n, l) => n + l.long, 0)
  const all = [...groups].map(([k, g]) => ({ ids: [k], axis: g.axis, lines: g.lines, v: mean(g.lines) }))
  const settled = []
  for (const axis of [0, 1]) {
    const mine = all.filter(g => g.axis === axis).sort((a, b) => a.v - b.v)
    for (const g of mine) {
      const last = settled.at(-1)
      const touch = last?.axis === axis && last.lines.some(a => g.lines.some(b => Math.min(a.span[1], b.span[1]) - Math.max(a.span[0], b.span[0]) > -1500))
      if (touch && g.v - last.first <= JOIN) { last.ids.push(...g.ids); last.lines.push(...g.lines); last.v = mean(last.lines) } else settled.push({ ...g, first: g.v })
    }
  }
  const to = new Map()
  for (const g of settled) {
    const sides = new Set(g.lines.map(l => l.side).filter(Boolean))
    const v = ink ? wallAt(ink, g.axis, g.v, g.lines.map(l => l.span), sides.size === 1 && !g.lines.some(l => !l.side) ? [...sides][0] : 0) : g.v
    for (const id of g.ids) to.set(id, round(v))
  }
  const at = c => c.map(i => to.get(top(i)) ?? round(nums[i].v))
  // Corners on a slant that nearly meet are one.
  const spots = []
  const meet = p => { const same = spots.find(q => far(p, q) < JOIN / 2); if (same) return same; spots.push(p); return p }
  const fresh = draft.rooms.map((r, n) => {
    const pts = rooms[n].map(at).map(meet)
    const corners = pts.filter((p, i) => far(p, pts[(i + 1) % pts.length]) > 1).filter((p, i, ps) => { const [a, b] = [ps[(i - 1 + ps.length) % ps.length], ps[(i + 1) % ps.length]]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1 })
    return corners.length > 2 && areaOf(corners) > LEAST_ROOM && !crossesItself(corners) ? { ...r, corners: rightWay(corners) } : null
  }).filter(Boolean)
  return { ...draft, rooms: fresh, walls: walls.map((w, n) => ({ ...draft.walls[n], line: w.map(at) })).filter(w => far(...w.line) > 150) }
}

// ── A plan of it ─────────────────────────────────────────────────

/** Which of a draft's things there wasn't a wall for, or room: their names in the list, each once with how many. */
const leftOut = names => [...new Set(names)].map(n => { const k = names.filter(x => x === n).length; return k > 1 ? k + ' x ' + n : n })

/**
 * A level drawn from a draft: { plan, left }, or null when it has no room. `base` null makes a new plan;
 * else the draft takes the place of what is on `level` there, lifts and stairs aside. `at` is where the left top of the drawing goes.
 */
export function planFrom(draft, { base = null, level = null, at = [0, 0], name = 'My restaurant' } = {}) {
  if (!draft.rooms.length) return null
  const start = base ? cleared(base, level) : barePlan(name)
  const on = level || groundOf(start)
  const move = p => [p[0] + at[0], p[1] + at[1]]
  const left = []
  let plan = start
  // The largest first, so that a small one is seen in the list as the later.
  for (const r of draft.rooms) {
    const corners = r.corners.map(move)
    const { plan: next, id } = addRoom(plan, on, corners, { at: [0, 1].map(k => Math.min(...corners.map(p => p[k]))), floor: USES[r.use], finish: ['kitchen', 'counter', 'toilet'].includes(r.use) ? 'tile' : 'cream', name: r.name || null })
    if (id) plan = next
    else left.push(r.name || 'A room')
  }
  if (plan.rooms.length === start.rooms.length) return null
  for (const w of draft.walls) {
    if (plan.walls.length >= MAX_WALLS) break
    const line = w.line.map(move)
    // One said twice, as a side of a room and by itself.
    if (plan.walls.some(v => v.level === on && line.every(p => toLine(p, v.line).far < 150))) continue
    const { plan: next, id } = addWall(plan, on, line)
    if (id) plan = w.low ? { ...next, walls: next.walls.map(v => (v.id === id ? { ...v, z: [0, 1100] } : v)) } : next
  }
  // The way in from the street first: guests come in by the first door that leads outside.
  const inward = d => { const by = draft.rooms.filter(r => near(r.corners, d.at) < 400); return by.length === 1 && by[0].use === 'guests' ? 1 : 0 }
  for (const d of [...draft.doors].sort((a, b) => inward(b) - inward(a) || (b.wide || 0) - (a.wide || 0))) {
    const t = door.get(d.key)
    const mid = move(d.at)
    const near = Math.min(Infinity, ...plan.walls.filter(w => w.level === on).map(w => toLine(mid, w.line).far))
    if (near > HANGS) { left.push(t.name); continue }
    plan = placeThing(plan, t, { mid, wide: d.wide }, on).plan
  }
  // What stands on the floor first, the largest before the small; then what stands on that or hangs.
  const rank = t => ({ top: 1, wall: 2, ceiling: 3 }[thing.get(t.key).on] ?? 0)
  const size = t => (t.wide ?? thing.get(t.key).size[0]) * (t.deep ?? thing.get(t.key).size[1])
  const here = onLevel(plan, on).rooms
  for (const d of [...draft.things].sort((a, b) => rank(a) - rank(b) || size(b) - size(a))) {
    const t = thing.get(d.key)
    // What hangs on a wall hangs on the side it looks to: a line on paper has two.
    const turn = d.faces * Math.PI / 180
    const mid = rank(d) === 2 ? [move(d.at)[0] + Math.sin(turn) * 200, move(d.at)[1] + Math.cos(turn) * 200] : move(d.at)
    if (plan.items.length >= MAX_THINGS || !here.some(r => near(r.outline, mid) < 300)) { left.push(t.name); continue }
    const options = d.seats ? { seats: d.seats } : t.key === 'menu-screens' && d.wide ? { count: clamp(round(d.wide / 1100), 1, 20) } : null
    // Along a wall something is said by its line on the paper: how deep it is comes from the list.
    const deep = rank(d) === 2 ? null : d.deep
    const clear = rank(d) ? mid : outOfWalls(mid, [d.wide ?? t.size[0], d.deep ?? t.size[1]], d.faces, here.find(r => near(r.outline, mid) < 300).outline)
    plan = placeThing(plan, t, { mid: clear, faces: d.faces, wide: d.wide, deep, options }, on, 120).plan
  }
  plan = peopleOn(plan)
  return checkPlan(plan) ? null : { plan, left: leftOut(left) }
}
/** How far a point is outside a room, 0 in it. */
const near = (outline, p) => (outline.reduce((odd, [ax, ay], i) => { const [bx, by] = outline[(i + 1) % outline.length]; return ay > p[1] !== by > p[1] && p[0] < ((bx - ax) * (p[1] - ay)) / (by - ay) + ax ? !odd : odd }, false) ? 0 : Math.min(...sidesOf(outline).map(s => toLine(p, s).far)))

/** The middle of a thing that a drawing has a little way into a wall, brought out of it. */
function outOfWalls(mid, [w, d], faces, outline) {
  const a = faces * Math.PI / 180
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [Math.cos(a) * x * w / 2 + Math.sin(a) * y * d / 2, -Math.sin(a) * x * w / 2 + Math.cos(a) * y * d / 2])
  let at = mid
  for (const [p, q] of sidesOf(outline)) {
    const long = far(p, q) || 1
    const n = [-(q[1] - p[1]) / long, (q[0] - p[0]) / long] // into the room
    const { t } = toLine(at, [p, q])
    const over = -Math.min(...corners.map(c => (at[0] + c[0] - p[0]) * n[0] + (at[1] + c[1] - p[1]) * n[1]))
    if (t > 0 && t < 1 && over > 0 && over < 600) at = [at[0] + n[0] * over, at[1] + n[1] * over]
  }
  return at
}

/** A plan with nothing on a level but what joins it to others. */
const cleared = (plan, level) => ({
  ...plan, rooms: plan.rooms.filter(r => r.level !== level), walls: plan.walls.filter(w => w.level !== level), items: plan.items.filter(i => i.level !== level || i.joins),
  looks: list(plan.looks).filter(l => l.level !== level), spots: { auto: true },
})

/** Where a drawing's left top goes so that the draft's rooms begin where a level's own do. */
export function alignedTo(plan, level, draft) {
  const own = plan?.rooms.filter(r => r.level === level).flatMap(r => r.outline)
  if (!own?.length || !draft?.rooms.length) return [0, 0]
  const said = draft.rooms.flatMap(r => r.corners)
  return [0, 1].map(k => Math.min(...own.map(p => p[k])) - Math.min(...said.map(p => p[k])))
}
