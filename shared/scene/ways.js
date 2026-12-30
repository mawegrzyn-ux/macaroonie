// Stairs, escalators and lifts (docs/RESTAURANT_SCENE.md 12): what joins two
// levels of a plan. How large one is on the floor, its steps, the line people go
// along and where they step on and off follow from its options and how far it
// climbs. A food lift (24) goes through levels as a lift does, but nobody rides
// it: it is no way (isWay()), only on more than one level (spans()). Plain arithmetic, in millimetres in the thing's own frame: `a` along
// its front to the right as someone in front of it sees it, `d` out of its
// front, `u` up from the lowest floor it serves. People step on at the front.
//
//   shapeOf(item, rise)   { size: [wide, deep], foot, head, line, ... }
//   settleWays(plan)      the plan with every way's levels, size and height right
//   wayAt(plan, item, l)  the way as one level sees it, or null
//   trouble(plan, item)   what can't work about its sizes, in words

import { frameOf } from './frame.js'
import { levelOf, upOf } from './levels.js'

export const WAYS = new Set(['stairs', 'escalator', 'lift'])
export const isWay = item => WAYS.has(item?.kind)
export const isHoist = item => item?.kind === 'foodLift'
/** Whether it is on every level it passes, not on one: `joins` names those it serves. */
export const spans = item => isWay(item) || isHoist(item)
/** The fewest levels it can serve. A food lift may open on one: the rest of the building needn't be drawn. */
export const leastLevels = item => (isHoist(item) ? 1 : 2)
export const SHAPES = ['straight', 'landing', 'l', 'u', 'spiral']
export const RUNS = ['up', 'down', 'pair']
export const STEP_WIDES = [600, 800, 1000]

const [RISER, GOING] = [170, 280]
const TALLEST = 220 // the highest step that can be climbed all day
const POLE = 60
const GAP = 100 // between the two halves of a U
const FLAT = 2200 // an escalator's level piece at each end
const SKIRT = 560 // what an escalator is wider than its steps
const SLOPE = Math.tan(30 * Math.PI / 180)
const WALLS = [450, 420] // a lift's shaft round its cabin: across, and front to back
const HOIST_WALLS = [200, 150] // a food lift's shaft round its cabin
const MOTOR = 900 // of its shaft over its highest opening
export const SILL = 900 // how high its openings start: as high as a counter
export const CABIN_HIGH = 2200
export const STAND = 450 // how far in front someone stands to step on

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
export const stairsOf = item => { const o = item.options || {}; return { shape: o.shape || 'straight', turn: o.turn || 'right', wide: o.wide || 1200, going: o.going || GOING, steps: o.steps || null } }
export const cabinOf = item => { const o = item.options || {}; return { wide: o.wide || 1100, deep: o.deep || 1400, door: o.door || 900 } }
export const hoistOf = item => { const o = item.options || {}; return { wide: o.wide || 600, deep: o.deep || 600, high: o.high || 800 } }
/** How high over a level's floor a food lift's opening on it starts, in millimetres. */
export const sillOf = (item, level) => item.options?.sills?.[level] ?? SILL
export const escalatorOf = item => ({ runs: item.options?.runs || 'up', step: item.options?.step || 800 })
export const stepsFor = (rise, steps) => clamp(steps || Math.ceil(rise / RISER - 0.05), 2, 80)

/** Stairs put together one flight after the other, from [0, 0] going back (towards -d). */
function climb(item, rise) {
  const { shape, turn, wide, going, steps: asked } = stairsOf(item)
  const steps = Math.max(shape === 'straight' || shape === 'spiral' ? 2 : 4, stepsFor(rise, asked))
  const riser = rise / steps
  const side = turn === 'left' ? -1 : 1
  const treads = []  // { pts, u }: each step's top
  const rails = []   // { a: [a, d, u], b: [a, d, u] } along the middle of a flight
  let [at, dir, u] = [[0, 0], [0, -1], 0]
  let line = []
  const rightOf = v => [-v[1], v[0]]
  const go = by => { at = [at[0] + dir[0] * by, at[1] + dir[1] * by] }
  const oblong = (deep, w) => { const r = rightOf(dir).map(v => v * w / 2); const e = [at[0] + dir[0] * deep, at[1] + dir[1] * deep]; return [[at[0] - r[0], at[1] - r[1]], [at[0] + r[0], at[1] + r[1]], [e[0] + r[0], e[1] + r[1]], [e[0] - r[0], e[1] - r[1]]] }
  const flight = n => {
    const from = [...at, u]
    line.push([at[0] - dir[0] * going / 2, at[1] - dir[1] * going / 2, u])
    for (let i = 0; i < n; i += 1) { u += riser; treads.push({ pts: oblong(going, wide), u }); go(going) }
    line.push([at[0] + dir[0] * going / 2, at[1] + dir[1] * going / 2, u + riser])
    rails.push({ a: from, b: [...at, u] })
  }

  if (shape === 'spiral') {
    const n = steps - 1
    const total = Math.max(1, Math.round(n * 30 / 90)) * 90
    const [step, R] = [side * total / n * Math.PI / 180, wide + POLE]
    const spot = (angle, r) => [Math.sin(angle) * r, Math.cos(angle) * r]
    for (let i = 0; i < n; i += 1) {
      const [p, q] = [i * step, (i + 1) * step]
      treads.push({ pts: [spot(p, POLE), spot(p, R), spot((p + q) / 2, R), spot(q, R), spot(q, POLE)], u: (i + 1) * riser })
    }
    const walked = Math.max(R * 0.62, R - 350)
    line = [[0, R, 0], ...Array.from({ length: n }, (_, i) => [...spot((i + 0.5) * step, walked), (i + 1) * riser]), [...spot(n * step, R), rise]]
    const out = spot(n * step, 1)
    return { size: [2 * R, 2 * R], treads, rails, line, steps, riser, spiral: { R, step, n }, foot: { at: [0, R + STAND], out: [0, 1] }, head: { at: out.map(v => v * (R + STAND)), out } }
  }

  if (shape === 'straight') flight(steps - 1)
  else {
    const all = Math.max(2, steps - 2)
    const first = Math.ceil(all / 2)
    flight(first)
    u += riser
    if (shape === 'landing') { treads.push({ pts: oblong(wide, wide), u, flat: true }); go(wide) }
    if (shape === 'l') {
      treads.push({ pts: oblong(wide, wide), u, flat: true })
      const r = rightOf(dir)
      at = [at[0] + dir[0] * wide / 2 + r[0] * side * wide / 2, at[1] + dir[1] * wide / 2 + r[1] * side * wide / 2]
      dir = r.map(v => v * side)
    }
    if (shape === 'u') {
      const r = rightOf(dir).map(v => v * side)
      const over = wide + GAP
      const was = at
      at = [at[0] + r[0] * over / 2, at[1] + r[1] * over / 2]
      treads.push({ pts: oblong(wide, over + wide), u, flat: true })
      const mid = [was[0] + dir[0] * wide / 2, was[1] + dir[1] * wide / 2]
      line.push([...mid, u], [mid[0] + r[0] * over, mid[1] + r[1] * over, u])
      at = [was[0] + r[0] * over, was[1] + r[1] * over]
      dir = dir.map(v => -v)
    }
    flight(all - first)
    // The second half is a step shorter: the floor up there comes that far in.
    const short = shape === 'u' ? (2 * first - all) * going : 0
    if (short) { treads.push({ pts: oblong(short, wide), u: rise, edge: true }); go(short); line.push([...at, rise]) }
  }
  // About the middle of all of it.
  const pts = treads.flatMap(t => t.pts)
  const [lo, hi] = [Math.min, Math.max].map(f => [0, 1].map(k => f(...pts.map(p => p[k]))))
  const mid = [0, 1].map(k => (lo[k] + hi[k]) / 2)
  const by = ([a, d, ...rest]) => [a - mid[0], d - mid[1], ...rest]
  const end = [at[0] + dir[0] * STAND, at[1] + dir[1] * STAND]
  return {
    size: [hi[0] - lo[0], hi[1] - lo[1]], steps, riser, line: line.map(by),
    treads: treads.map(t => ({ ...t, pts: t.pts.map(by) })), rails: rails.map(r => ({ a: by(r.a), b: by(r.b) })),
    foot: { at: by([0, STAND]), out: [0, 1] }, head: { at: by(end), out: [...dir] },
  }
}

export function shapeOf(item, rise) {
  if (item.kind === 'stairs') return climb(item, rise)
  if (item.kind === 'lift') {
    const { wide, deep } = cabinOf(item)
    const size = [wide + WALLS[0], deep + WALLS[1]]
    const front = { at: [0, size[1] / 2 + STAND + 150], out: [0, 1] }
    // The cabin's middle: its door side is 220 behind the shaft's front.
    return { size, foot: front, head: front, cabin: [0, (size[1] / 2 - 220) - deep / 2] }
  }
  if (isHoist(item)) {
    const { wide, deep } = hoistOf(item)
    const size = [wide + HOIST_WALLS[0], deep + HOIST_WALLS[1]]
    const front = { at: [0, size[1] / 2 + STAND], out: [0, 1] }
    return { size, foot: front, head: front, cabin: [0, size[1] / 2 - 50 - deep / 2] }
  }
  const { runs, step } = escalatorOf(item)
  const unit = step + SKIRT
  const deep = rise / SLOPE + 2 * FLAT
  const lane = (dir, a) => ({ dir, a, line: [[a, deep / 2, 0], [a, deep / 2 - FLAT, 0], [a, FLAT - deep / 2, rise], [a, -deep / 2, rise]] })
  const lanes = runs === 'pair' ? [lane('up', unit / 2), lane('down', -unit / 2)] : [lane(runs, 0)]
  return {
    size: [unit * lanes.length, deep], step, unit, lanes, line: lanes[0].line,
    foot: { at: [0, deep / 2 + STAND], out: [0, 1] }, head: { at: [0, -deep / 2 - STAND], out: [0, -1] },
  }
}

export const riseOf = (plan, item) => upOf(plan, item.joins?.at(-1)) - upOf(plan, item.joins?.[0])
/** [a, d] of a way's own frame on the plan, in millimetres. */
export function placer(item) {
  const f = frameOf(item)
  return ([a, d]) => [0, 1].map(i => f.mid[i] * 1000 + f.right[i] * a + f.n[i] * d)
}
/** Which way [a, d] points on the plan. */
export const turner = item => { const f = frameOf(item); return ([a, d]) => [0, 1].map(i => f.right[i] * a + f.n[i] * d) }

/** The line people keep to on stairs: right of the middle as they go. In metres on the plan, height last. */
function besideMiddle(points, by) {
  return points.map((p, i) => {
    const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [p[0] - (b[1] - a[1]) / l * by, p[1] + (b[0] - a[0]) / l * by, p[2]]
  })
}
/**
 * Every way there is to go on it: [{ way, kind, from, to (levels), on, off: [x, y], line, secs }] in
 * metres; `line` the points [x, y, height over the lowest floor] from where one steps on to where one
 * steps off, null in a lift. `secs` is about how long it takes.
 */
export function lanesOf(plan, item) {
  const rise = riseOf(plan, item)
  const s = shapeOf(item, rise)
  const put = placer(item)
  const at = ([a, d, u = 0]) => [...put([a, d]).map(v => v / 1000), u / 1000]
  const base = { way: item.id, kind: item.kind }
  if (item.kind === 'lift') {
    const gate = at(s.foot.at).slice(0, 2)
    return item.joins.flatMap(from => item.joins.filter(to => to !== from).map(to => ({ ...base, from, to, on: gate, off: gate, line: null, secs: 14 + Math.abs(upOf(plan, to) - upOf(plan, from)) / 1000 })))
  }
  const lane = (up, line, pace) => {
    // On and off a step before the first and after the last.
    const more = (p, q, by) => { const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [p[0] + (p[0] - q[0]) / l * by, p[1] + (p[1] - q[1]) / l * by, p[2]] }
    const out = item.kind === 'stairs' ? 0.36 : 0.45
    const whole = [more(line[0], line[1], out), ...line, more(line.at(-1), line.at(-2), out)]
    const long = whole.slice(1).reduce((n, q, i) => n + Math.hypot(...q.map((v, k) => v - whole[i][k])), 0)
    const [from, to] = up ? item.joins : [...item.joins].reverse()
    return { ...base, from, to, on: whole[0].slice(0, 2), off: whole.at(-1).slice(0, 2), line: whole, secs: long / pace }
  }
  if (item.kind === 'escalator') return s.lanes.map(l => { const line = l.line.map(at); return lane(l.dir === 'up', l.dir === 'up' ? line : line.reverse(), 0.5) })
  const { wide } = stairsOf(item)
  const by = wide < 800 ? 0 : Math.min(wide / 4, 320) / 1000
  const line = s.line.map(at)
  return [lane(true, besideMiddle(line, by), 0.62), lane(false, besideMiddle([...line].reverse(), by), 0.62)]
}

/** Where people step on and off, or stand at a food lift's opening: [{ level, at: [x, y] mm, out: the way one steps off }], one a level it serves. */
export function gatesOf(plan, item) {
  const s = shapeOf(item, riseOf(plan, item))
  const [put, turn] = [placer(item), turner(item)]
  return item.joins.map((level, i) => { const g = i === 0 ? s.foot : s.head; return { level, at: put(g.at), out: turn(g.out) } })
}

/** How high a food lift's shaft is on a level: up to the ceiling where it goes on, and round its motor where it ends. */
function shaftHigh(plan, item, l) {
  return upOf(plan, item.joins.at(-1)) > l.up ? l.high : Math.min(l.high, sillOf(item, l.id) + hoistOf(item).high + MOTOR)
}

/**
 * The way as someone on one level sees it: null where it isn't. `part` is
 * 'foot' (it starts here), 'stop' (a lift's door or a food lift's opening), 'shaft' (it goes by) or 'top' (it comes up or goes
 * through the floor here); `under` how far its foot is below this floor.
 */
export function wayAt(plan, item, level) {
  const l = levelOf(plan, level)
  const [low, high] = [upOf(plan, item.joins[0]), upOf(plan, item.joins.at(-1))]
  if (!l || l.up < low || l.up > high) return null
  const lift = item.kind === 'lift' || isHoist(item)
  const part = lift ? (item.joins.includes(level) ? 'stop' : 'shaft') : l.up === low ? 'foot' : 'top'
  const z = isHoist(item) ? [0, shaftHigh(plan, item, l)] : lift ? [0, Math.min(l.high, 2600)] : part === 'foot' ? [0, high - low] : [0, 1100]
  return { ...item, z, part, under: l.up - low, rise: high - low, stops: item.joins.map(id => upOf(plan, id) - low) }
}

/** Every way with its levels in order, its size and height worked out again; one with nowhere to go is gone. Its front stays where it is, a food lift's back. */
export function settleWays(plan) {
  let same = true
  const items = plan.items.flatMap(item => {
    if (!spans(item)) return [item]
    const joins = item.joins.filter(id => levelOf(plan, id)).sort((a, b) => upOf(plan, a) - upOf(plan, b))
    const food = isHoist(item)
    if (joins.length < leastLevels(item) || (!food && item.kind !== 'lift' && joins.length !== 2)) { same = false; return [] }
    const rise = upOf(plan, joins.at(-1)) - upOf(plan, joins[0])
    const size = shapeOf({ ...item, joins }, rise).size.map(Math.round)
    const top = food ? rise + shaftHigh(plan, { ...item, joins }, levelOf(plan, joins.at(-1))) : rise
    // The height of an opening is kept for as long as its level is there, also while it doesn't open on it.
    const sills = Object.entries(item.options?.sills || {})
    const kept = sills.filter(([id]) => levelOf(plan, id))
    if (joins.join() === item.joins.join() && item.level === joins[0] && size.join() === item.size.join() && item.z?.[1] === top && kept.length === sills.length) return [item]
    same = false
    const { n } = frameOf(item)
    const spot = item.spot.map((v, i) => Math.round(v + n[i] * (item.size[1] - size[1]) / (food ? -2 : 2)))
    return [{ ...item, joins, level: joins[0], size, spot, z: [0, top], ...(kept.length === sills.length ? {} : { options: { ...item.options, sills: Object.fromEntries(kept) } }) }]
  })
  return same ? plan : { ...plan, items }
}

/** What can't work about a way's own sizes, each a sentence that follows its name. */
export function trouble(plan, item) {
  const rise = riseOf(plan, item)
  const out = []
  if (item.kind === 'stairs') {
    const { shape, wide, going } = stairsOf(item)
    const { steps, riser, spiral } = shapeOf(item, rise)
    if (riser > TALLEST) out.push(`has steps ${Math.round(riser / 10)} cm high: 22 is the most people can climb. Give it more steps.`)
    if (riser < 100) out.push(`has steps only ${Math.round(riser / 10)} cm high: people trip on those. Give it fewer steps.`)
    if (!spiral && going < 220) out.push(`has steps ${Math.round(going / 10)} cm deep: a foot needs 22 or more.`)
    if (wide < (spiral ? 700 : 800)) out.push(`is ${Math.round(wide / 10)} cm wide: people can't pass.`)
    if (shape === 'straight' && steps > 18) out.push('climbs ' + steps + ' steps with no landing: 18 is the most.')
    if (spiral && Math.PI * 2 / Math.abs(spiral.step) * riser < 2000) out.push('has less than 2 m over your head where it goes round.')
  }
  if (item.kind === 'escalator' && rise > 13000) out.push('climbs over 13 m: use two, one after the other.')
  if (item.kind === 'lift') {
    const { wide, deep, door } = cabinOf(item)
    if (wide < 900 || deep < 1100) out.push('has a cabin too small to stand in with a bag: 90 by 110 cm is the least.')
    if (door > wide) out.push('has a door wider than its cabin.')
    if (door < 700) out.push('has a door under 70 cm: people can\'t get in.')
    for (const id of item.joins) { const l = levelOf(plan, id); if (l && l.high < CABIN_HIGH + 100) out.push(`doesn't fit under the ceiling of ${l.name}: it needs 2.3 m.`) }
  }
  if (isHoist(item)) {
    const { high } = hoistOf(item)
    for (const id of item.joins) {
      const l = levelOf(plan, id)
      const sill = sillOf(item, id)
      if (l && sill + high + 100 > l.high) out.push(`doesn't fit under the ceiling of ${l.name}: its opening goes up to ${Math.round((sill + high) / 10)} cm.`)
      else if (l && sill > 1400) out.push(`opens ${Math.round(sill / 10)} cm up on ${l.name}: people can't reach into it. Most open at 90 cm or lower.`)
    }
  }
  return out
}
