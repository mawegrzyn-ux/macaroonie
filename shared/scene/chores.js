// What a cook does at a thing, second by second (docs/RESTAURANT_SCENE.md 32). The
// things they work with are there before they come and stay when they go: a hand
// reaches for one, it moves with the hand, and it is put back. So a move is told by
// the tool, and the hand that holds it follows its grip.
//
// All of it is in the cook's own place at the thing: metres, x to their left, y up
// from the floor they stand on, z ahead of them, the worktop's edge at EDGE. Pure
// arithmetic: the drawing is admin/src/components/scene/three/station.js.

import { footprintOf, frameOf, leanOf } from './frame.js'
import { inside } from './shape.js'

/** How far a cook stands from what they work at. */
export const EDGE = 0.34
/** They turn to it first, then reach, and let go at the end. */
export const [TURNS, REACH, LETS] = [0.55, 0.45, 0.35]
/** Putting down or taking up what they carry. */
export const HANDLE = 1.1

// What a cook does at a thing. Without one of its own: `wipe` on a worktop, `check` before something tall.
const CHORES = {
  fryer: 'fry', noodleBoiler: 'fry', fryBin: 'scoop', wokCooker: 'toss', gasHob: 'stir', inductionHob: 'stir',
  griddle: 'flip', chargrill: 'flip', teppanTable: 'flip', kebabGrill: 'carve',
  sauceTable: 'chop', plainBench: 'chop', pizzaCounter: 'chop', saladCounter: 'chop', butcherBlock: 'chop', drawerBench: 'pack',
  sinkTable: 'wash', rinseSink: 'wash', handBasin: 'rinse',
}
// On these there is room for what they carry.
const CARRIES = ['chop', 'pack']
const [LOW, TALL] = [0.6, 1.25]

/** The worktop of each chore: how wide and deep what lies on it is. */
const SPREAD = { chop: [0.44, 0.3], pack: [0.56, 0.3], tray: [0.34, 0.26] }

/** What lies or stands on a thing's top, as outlines on the plan. */
const standingOn = (item, items) => {
  const top = item.z?.[1] ?? 900
  return items.filter(i => i.id !== item.id && i.level === item.level && (i.z?.[0] ?? 0) < top + 320 && (i.z?.[1] ?? 0) > top + 15 && i.kind !== 'hood').map(footprintOf)
}

const bowlsOf = (item, wide) => item.options?.bowls?.length || Math.max(1, Math.round(wide / 1.2))
/** Before the bowl of a sink that is nearest its middle. */
function beforeBowl(item, f, { at }) {
  const n = bowlsOf(item, f.size[0])
  const x = n % 2 ? 0 : -f.size[0] / n / 2
  return [at[0] + f.right[0] * x, at[1] + f.right[1] * x, at[2]]
}

/**
 * A cook's place at a thing: { id, at, look, level, work, top, board, tray }. `top` is how high they work, over the
 * floor they stand on (`under`: how high that is there). `board` and `tray` are how far to their left there is room
 * for what they work on and what they carry, or null. `stand` is where and which way they stand ({ at, look }).
 */
export function stationOf(item, items, stand, under = 0) {
  const f = frameOf(item)
  const top = ((item.z?.[1] ?? 900) + (item.raised || 0)) / 1000 - under
  const plain = !leanOf(item)
  let work = CHORES[item.kind]
  if (!work || !plain || (top > TALL && work !== 'carve') || top < LOW) work = top < TALL && top > LOW && plain && item.kind !== 'coldRoom' ? 'wipe' : 'check'
  if (work === 'wash' && item.kind === 'sinkTable') stand = { ...stand, at: beforeBowl(item, f, stand) }
  const s = { id: item.id, ...stand, work, top: work === 'carve' ? ((item.z?.[0] ?? 900) + (item.raised || 0)) / 1000 - under : top, high: top, wide: f.size[0], board: null, tray: null }
  if (!SPREAD[work]) return s
  const taken = standingOn(item, items)
  // From their own place to the plan: x to their left.
  const [lx, ly] = [s.look[1], -s.look[0]]
  const on = (x, z) => [0, 1].map(k => s.at[k] + [lx, ly][k] * x + s.look[k] * z)
  const room = (x, [w, d], from) => {
    if (Math.abs(x) + w / 2 > f.size[0] / 2 - 0.02 || from + d > f.size[1] - 0.02) return false
    const spots = [-0.5, 0, 0.5].flatMap(a => [0, 0.5, 1].map(b => on(x + a * w, EDGE + from + b * d)))
    return !taken.some(pts => spots.some(p => inside(pts, p)))
  }
  const boards = [0, 0.12, -0.12, 0.24, -0.24].filter(x => room(x, SPREAD[work], 0.05))
  // Nowhere to work on it: they wipe what is free.
  if (!boards.length) return { ...s, work: 'wipe' }
  const beside = (SPREAD[work][0] + SPREAD.tray[0]) / 2 + 0.05
  const trayBy = x => (CARRIES.includes(work) ? [beside, beside + 0.15, -beside, -beside - 0.15].map(d => x + d).filter(d => Math.abs(d) < 0.62).find(d => room(d, SPREAD.tray, 0.05)) : null) ?? null
  // Before them if there is room for a tray beside it, or else a little aside.
  s.board = boards.find(x => trayBy(x) != null) ?? boards[0]
  s.tray = trayBy(s.board)
  return s
}

// How long one round of a chore is, and the most of them in a visit.
const ROUND = { fry: 3.3, scoop: 2.5, toss: 3.2, stir: 3, flip: 3.4, carve: 2.6, chop: 3.2, pack: 1.7, wash: 2.8, rinse: 2.4, wipe: 2.2, check: 2.2 }
const ROUNDS = { fry: [1, 2], scoop: [2, 2], toss: [1, 2], stir: [1, 2], flip: [1, 2], chop: [1, 2], pack: [2, 3], wash: [1, 2] }
/** How many rounds a visit has: `n` is any whole number. */
export const roundsOf = (work, n) => { const [a, b] = ROUNDS[work] || [1, 1]; return a + n % (b - a + 1) }
/** How long a visit takes, turning to it and letting go too. */
export const secsOf = (work, n) => TURNS + REACH + ROUND[work] * roundsOf(work, n) + LETS

const soft = k => { const t = Math.max(0, Math.min(1, k)); return t * t * (3 - 2 * t) }
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k)
/** Through places at moments: [[second, [..]], ...]. */
export function through(t, keys) {
  if (t <= keys[0][0]) return keys[0][1]
  const i = keys.findIndex(k => k[0] >= t)
  if (i < 0) return keys.at(-1)[1]
  const [[a, from], [b, to]] = [keys[i - 1], keys[i]]
  return mix(from, to, soft((t - a) / (b - a)))
}
const swing = (t, a, b) => soft((t - a) / 0.25) * soft((b - t) / 0.25)
const TAU = Math.PI * 2

/** Where a thing that moves with a hand is: [x, y, z, pitch, turn, roll]; pitch lifts its near end, roll lifts its left. */
const moved = (rest, d) => rest.map((v, i) => v + (d[i] || 0))
/** The tools they bring to a station that its thing doesn't have: where each lies when nobody works there. */
export function toolsOf({ work, top, board: x }) {
  const onto = EDGE + 0.2
  if (work === 'chop') return { knife: [x - 0.16, top + 0.026, EDGE + 0.25, 0, 0.12, 1.5] }
  if (work === 'pack') return { tongs: [x - 0.2, top + 0.075, onto + 0.02, 0.1, 0, 0], bite: [x - 0.2, top + 0.02, onto + 0.03, 0, 0, 0] }
  if (work === 'flip') return { slice: [-0.25, top + 0.03, EDGE + 0.3, 0.06, 0.15, 0], patty0: [-0.07, top + 0.024, EDGE + 0.27, 0, 0, 0], patty1: [0.08, top + 0.024, EDGE + 0.25, 0, 0, 0] }
  if (work === 'scoop') return { scoop: [-0.1, top + 0.07, EDGE + 0.3, 0.25, 0, 0] }
  if (work === 'carve') return { blade: [-0.2, top + 0.05, EDGE + 0.2, 0, 0.3, 1.5] }
  if (work === 'wash') return { plate: [0.04, top + 0.03, EDGE + 0.24, -0.35, 0, 0], sponge: [-0.19, top + 0.02, EDGE + 0.07, 0, 0, 0] }
  if (work === 'wipe') return { cloth: [-0.18, top + 0.012, EDGE + 0.1, 0, 0, 0] }
  return {}
}

const rest = (s, x = 0.22) => [x, s.top + 0.045, EDGE]
/** The one of some tools of the thing itself that is taken at a round: near enough to reach, each in turn. */
const turnOf = (all, n) => { const near = all.filter(t => Math.abs(t.grip[0]) < 0.42); const list = near.length ? near : all; return list[n % list.length] }

const MOVES = {
  /** A basket by its handle: up out of the oil, shaken, and down again. */
  fry(s, t, n, own) {
    const b = turnOf(own.filter(o => o.name === 'basket'), n)
    if (!b) return {}
    const shake = swing(t, 1, 2.15)
    const [x, y, z, pitch] = through(t, [[0, [0, 0, 0, 0]], [0.3, [0, 0.03, 0, -0.05]], [0.95, [0, 0.23, -0.03, -0.16]], [2.2, [0, 0.23, -0.03, -0.16]], [2.85, [0, 0.01, 0, 0]], [2.95, [0, 0, 0, 0]]])
    const [hand, other] = b.grip[0] > 0.04 ? ['L', 'R'] : ['R', 'L']
    return {
      tools: { [b.id]: [x + 0.018 * shake * Math.sin(t * TAU * 3.6), y + 0.014 * shake * Math.sin(t * TAU * 3.6 + 1), z, pitch, 0, 0.05 * shake * Math.sin(t * TAU * 3.6)] },
      [hand]: t < 3 && { tool: b.id }, [other]: { at: rest(s, other === 'L' ? 0.25 : -0.25) }, lean: 0.1, head: [0.42, b.grip[0] * 1.2], turn: b.grip[0] * 0.4,
    }
  },
  /** Under the fries, up, a shake, and back in. */
  scoop(s, t) {
    const at = moved(toolsOf(s).scoop, through(t, [[0, [0, 0, 0, 0, 0, 0]], [0.5, [0.02, -0.035, 0.05, 0.25, 0, 0]], [1, [0.04, 0.13, -0.02, -0.3, 0, 0]], [1.7, [0.06, 0.13, -0.02, -0.3, 0.1, 0]], [2.15, [0.02, 0.03, 0.03, 0.15, 0, 0]], [2.5, [0, 0, 0, 0, 0, 0]]]))
    const shake = swing(t, 0.95, 1.75) * Math.sin(t * TAU * 3.2)
    at[0] += 0.02 * shake
    at[5] += 0.12 * shake
    return { tools: { scoop: at }, R: { tool: 'scoop' }, L: { at: rest(s, 0.24) }, lean: 0.14, head: [0.45, -0.05] }
  },
  /** The wok is rocked by its handle and the ladle turns what is in it. */
  toss(s, t, n, own) {
    const w = turnOf(own.filter(o => o.name === 'wok'), n)
    if (!w) return {}
    const k = swing(t, 0.1, 3.1)
    const go = t * TAU * 1.25
    const up = Math.max(0, Math.sin(go)) ** 2
    const [x, y, z] = w.middle
    return {
      tools: { [w.id]: [0, 0.055 * up * k, 0.04 * k * Math.cos(go), 0.16 * k * Math.sin(go + 0.5), 0, 0], ladle: [x - 0.03 + 0.05 * k * Math.cos(go * 0.5), y + 0.05 + 0.03 * k * Math.abs(Math.sin(go * 0.5)), z - 0.03 + 0.05 * k * Math.sin(go * 0.5), 0.55, 0.4, 0] },
      L: { tool: w.id }, R: { tool: 'ladle' }, lean: 0.13, head: [0.45, x], turn: x * 0.5,
    }
  },
  /** A spoon round the pan, its handle held. */
  stir(s, t, n, own) {
    const p = turnOf(own.filter(o => o.name === 'pan'), 0)
    if (!p) return {}
    const k = swing(t, 0, 2.95)
    const go = t * TAU * 0.85
    const [x, y, z] = p.middle
    const r = p.r * 0.45 * k
    const shakes = p.moves ? swing(t, 1.8, 2.7) * Math.sin(t * TAU * 3) * 0.02 : 0
    return {
      tools: { spoon: [x + r * Math.cos(go) - p.r * 0.35 * (1 - k), y + 0.012, z + r * Math.sin(go) + shakes, 0.75, 0.35 + 0.12 * k * Math.cos(go), 0], ...(p.moves ? { [p.id]: [0, 0, shakes, 0, 0, 0] } : {}) },
      R: { tool: 'spoon' }, L: p.moves ? { tool: p.id } : { at: rest(s, 0.24) }, lean: 0.14, head: [0.46, x], turn: x * 0.5,
    }
  },
  /** The slice goes under one, turns it over and presses it; then the other. */
  flip(s, t, n) {
    const home = toolsOf(s)
    const which = n % 2
    const key = 'patty' + which
    const [px, py, pz] = home[key]
    const by = [px - home.slice[0], 0, pz - 0.03 - home.slice[2]]
    const over = soft((t - 1.3) / 0.5)
    const arc = Math.sin(Math.PI * soft((t - 1.15) / 0.8)) * 0.12
    const slice = moved(home.slice, through(t, [[0, [0, 0, 0, 0, 0, 0]], [0.55, [by[0], 0.02, by[2] - 0.1, 0.18, 0.05, 0]], [0.95, [by[0], -0.014, by[2], 0.1, 0.05, 0]], [1.25, [by[0], -0.01, by[2], 0.1, 0.05, 0]], [2, [by[0], 0.05, by[2] - 0.06, 0.15, 0.05, 0]], [2.25, [by[0], 0.016, by[2] - 0.02, 0.16, 0.05, 0]], [2.6, [by[0], 0.012, by[2] - 0.02, 0.16, 0.05, 0]], [3.2, [0, 0, 0, 0, 0, 0]]]))
    slice[1] += arc * 0.8
    slice[5] += Math.sin(Math.PI * over) * 1.3
    return { tools: { slice, [key]: [px, py + arc, pz, 0, 0, Math.PI * (over + (n >> 1) % 2)] }, R: { tool: 'slice' }, L: { at: rest(s, 0.25) }, lean: 0.14, head: [0.45, -0.05] }
  },
  /** Down along the meat with a long knife. */
  carve(s, t) {
    const k = (t % 0.85) / 0.85
    const on = swing(t, 0.1, 2.45)
    const home = toolsOf(s).blade
    const high = s.high - s.top
    const at = [-0.09, s.top + high * (k < 0.7 ? 0.72 - 0.42 * soft(k / 0.7) : 0.3 + 0.42 * soft((k - 0.7) / 0.3)), EDGE + 0.2, 0.2, 0.9, 0.25]
    return { tools: { blade: mix(home, at, on) }, R: { tool: 'blade' }, L: { at: rest(s, 0.26) }, lean: 0.08, head: [0.25, -0.1] }
  },
  /** One hand holds what is cut, the knife goes along it. */
  chop(s, t) {
    const home = toolsOf(s).knife
    const on = soft(t / 0.45) * soft((3.15 - t) / 0.45)
    const cuts = swing(t, 0.45, 2.7)
    const x = s.board + 0.05 - 0.075 * Math.max(0, Math.min(1, (2.7 - t) / 2.2))
    const beat = Math.abs(Math.sin(t * Math.PI * 2.9))
    const at = [x, s.top + 0.024 + 0.006 * beat * cuts + 0.02 * (1 - cuts), EDGE + 0.29, 0.06 + 0.2 * beat * cuts, 0.12, 0]
    return { tools: { knife: mix(home, at, on) }, R: { tool: 'knife' }, L: { at: [Math.max(x + 0.075, s.board + 0.08), s.top + 0.075, EDGE + 0.12] }, lean: 0.17, head: [0.5, s.board] }
  },
  /** From the heap to the box with the tongs. */
  pack(s, t) {
    const { tongs, bite } = toolsOf(s)
    const to = [0.29, 0, 0]
    const at = through(t, [[0, [0, 0, 0]], [0.25, [0, -0.02, 0.01]], [0.4, [0, -0.02, 0.01]], [0.85, [to[0], 0.07, to[2]]], [1.0, [to[0], 0.03, to[2]]], [1.15, [to[0], 0.03, to[2]]], [1.6, [0, 0.03, 0]], [1.7, [0, 0, 0]]])
    // It is taken out of the heap and lies in the box until the next is: under the others, where it isn't missed.
    const held = t > 0.4 && t < 1.1
    const lies = t <= 0.4 ? [0, 0, 0] : [to[0], -0.012, to[2]]
    return { tools: { tongs: moved(tongs, at), bite: moved(bite, held ? [at[0], at[1] + 0.02, at[2] - 0.01] : lies) }, R: { tool: 'tongs' }, L: { at: [s.board + 0.2, s.top + 0.06, EDGE + 0.1] }, lean: 0.14, head: [0.45, 0.25 * soft((t - 0.4) / 0.3) * soft((1.5 - t) / 0.3) - 0.1], turn: 0.1 * (at[0] / to[0]) - 0.05 }
  },
  /** A plate up out of the water, rubbed round, and down again. */
  wash(s, t) {
    const { plate, sponge } = toolsOf(s)
    const up = soft(t / 0.5) * soft((2.75 - t) / 0.4)
    const rub = swing(t, 0.6, 2.3)
    const go = t * TAU * 1.3
    const on = moved(plate, [0, 0.15 * up, -0.08 * up, -0.55 * up, 0, 0])
    return {
      tools: { plate: on, sponge: mix(sponge, [on[0] - 0.02 + 0.045 * rub * Math.cos(go), on[1] + 0.02 + 0.04 * rub * Math.sin(go), on[2] - 0.03 + 0.03 * rub * Math.sin(go), -0.9, 0, 0], up) },
      L: { tool: 'plate' }, R: { tool: 'sponge' }, lean: 0.17, head: [0.48, 0],
    }
  },
  /** Hands under the tap. */
  rinse(s, t) {
    const go = t * TAU * 1.5
    return { L: { at: [0.035, s.top + 0.06 + 0.012 * Math.sin(go), EDGE + 0.06 + 0.02 * Math.sin(go)] }, R: { at: [-0.035, s.top + 0.06 - 0.012 * Math.sin(go), EDGE + 0.06 - 0.02 * Math.sin(go)] }, lean: 0.18, head: [0.45, 0] }
  },
  wipe(s, t) {
    const go = t * TAU * 0.9
    const k = swing(t, 0.1, 2.1)
    return { tools: { cloth: moved(toolsOf(s).cloth, [0.16 * k * (1 - Math.cos(go)) * 0.9, 0, 0.05 * k * Math.sin(go * 2), 0, 0, 0]) }, R: { tool: 'cloth' }, L: { at: rest(s, 0.26) }, lean: 0.15, head: [0.4, 0] }
  },
  /** One hand on its door, and a look. */
  check(s, t) {
    return { R: { at: [-0.14, Math.min(1.12, Math.max(0.8, s.high - 0.12)), EDGE - 0.05] }, lean: 0.06 + 0.05 * swing(t, 0.3, 1.9), head: [0.12 + 0.2 * swing(t, 0.5, 1.8), 0.15 * Math.sin(t * 1.4)] }
  },
}
/** Tools a cook brings to a thing that has its own part to work in: where that lies says where they do. */
export function addTools(s, own) {
  const all = { ...toolsOf(s) }
  if (s.work === 'toss') { const w = turnOf(own.filter(o => o.name === 'wok'), 0); if (w) all.ladle = [w.middle[0] - 0.03, w.middle[1] + 0.05, w.middle[2] - 0.03, 0.55, 0.4, 0] }
  if (s.work === 'stir') { const p = turnOf(own.filter(o => o.name === 'pan'), 0); if (p) all.spoon = [p.middle[0] - p.r * 0.35, p.middle[1] + 0.012, p.middle[2], 0.75, 0.35, 0] }
  return all
}

/**
 * A moment of a visit: { tools: { name: [x, y, z, pitch, turn, roll] }, L, R, lean, head, turn }. `u` is how many seconds
 * it has gone on, `n` which visit it is (any whole number), `own` the tools that are part of the thing: [{ id, name,
 * grip, middle, r, moves }], which are told as how far they are from where they belong. A hand has { tool } while it
 * holds one, or { at } when it is only put somewhere, or nothing.
 */
export function momentOf(s, u, n, own = []) {
  const t = u - TURNS - REACH
  const rounds = roundsOf(s.work, n)
  const long = ROUND[s.work]
  const round = Math.max(0, Math.min(rounds - 1, Math.floor(t / long)))
  const at = Math.max(0, Math.min(long, t - round * long))
  const is = MOVES[s.work](s, at, n + round, own)
  const off = u < TURNS * 0.75 || t > rounds * long
  const hand = h => (h && !(off && h.tool) ? h : null)
  return { tools: is.tools || {}, L: hand(is.L), R: hand(is.R), lean: is.lean ?? 0.1, head: is.head || [0.3, 0], turn: is.turn || 0 }
}

// ---------- what they carry from one worktop to another
/** Where it is before someone who carries it, and where hands hold it: as far to each side. */
export const CARRIED = [0, 1.02, 0.31, 0, 0, 0]
export const HOLDS = 0.165
export const trayAt = s => [s.tray, s.top + 0.004, EDGE + 0.18, 0, 0, 0]
/** How far it is from the worktop (0) to their hands (1) while they put it down or take it up, and whether they hold it. */
export function handled(u, down) {
  const k = down ? 1 - soft((u - 0.3) / 0.5) : soft((u - 0.45) / 0.5)
  return { k, holds: down ? u < 0.82 : u > 0.12 }
}

/**
 * A finger on a screen: how far along it and down it is (0 to 1), and how far off it in metres, `t` seconds on. Every
 * `every` seconds it touches somewhere else.
 */
export function tapping(t, every = 0.8, seed = 0) {
  const spot = n => { const at = Math.abs(Math.sin((n + seed) * 12.9898) * 43758.5453); return [0.2 + 0.6 * (at % 1), 0.25 + 0.5 * ((at * 7.3) % 1)] }
  const n = Math.floor(t / every)
  const k = t / every - n
  const [a, b] = mix(spot(n), spot(n + 1), soft(k / 0.55))
  return { a, b, off: 0.008 + 0.06 * (1 - soft((k - 0.45) / 0.2) * soft((1 - k) / 0.2)) }
}
