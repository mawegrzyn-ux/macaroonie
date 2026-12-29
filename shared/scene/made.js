// A thing of a group's own, made of simple shapes (docs/RESTAURANT_SCENE.md
// 21): what Pepper makes of a photo. It is numbers, never code or a file, and a plan
// holds it whole, in the thing's options.made, so a plan that goes elsewhere (a
// practice copy, one saved before) draws it by itself. Pure; three/made.js draws it.
//
//   made    { size: [wide, high, deep], on?, parts: [{ name, of, colour }], shapes: [...] }
//   parts   up to MAX_PARTS: what it is made of (MADE_OF) and its colour. Each can be
//           given another in the designer: options.look, by 'p0', 'p1'...
//   shapes  each { kind, part, at, size, turn?, edge?, top?, points?, mirror?, copies?, step? }
//
// Millimetres, in the thing's own frame: x to the right of its middle as someone in
// front of it sees it, y up from its foot, z out of its middle towards the front.
//   box     `at` its middle, `size` [wide, high, deep], `edge` how round its edges are; `top`: how
//           large its top is, 1 as its foot, 0 a point
//   round   an upright cylinder of `size`; `top` as a box's
//   ball    as wide, high and deep as `size`
//   turned  `points` [out, up] from the bottom to the top, turned round; `at` the middle of its foot
//   cut     a board cut to an outline: `points` [right, up] of `at`, size[2] thick
//   pipe    through `points` [x, y, z], size[0] thick
// `turn` is degrees about x, y and z, z first. `mirror`: another one left for right. `copies`:
// so many in all, each `step` from the one before.

import { MAX_PARTS } from './sizes.js'

export const SHAPES = ['box', 'round', 'ball', 'turned', 'cut', 'pipe']
/** What a part may be made of: what it is called, how the model is told of it, `wood` when woods suit it, `plain` when it has no colour of its own to pick. */
export const MADE_OF = {
  paint: { name: 'Painted', about: 'painted wood or metal, plastic, laminate' },
  matt: { name: 'Matt', about: 'anything with no shine: matt paint, card, clay' },
  gloss: { name: 'Shiny', about: 'glazed pottery, lacquer, shiny plastic' },
  wood: { name: 'Wood', about: 'wood you can see the grain of, in the colour given', wood: true },
  steel: { name: 'Brushed steel', about: 'stainless steel as in a kitchen' },
  metal: { name: 'Metal', about: 'any other metal: chrome, brass, copper, black metal' },
  iron: { name: 'Cast iron', about: 'rough black iron' },
  glass: { name: 'Glass', about: 'a clear pane, hardly seen: what is behind it shows' },
  tinted: { name: 'Coloured glass', about: 'jars, frosted or coloured glass you can half see through; full bottles are gloss' },
  marble: { name: 'White marble', about: 'white marble', plain: true },
  blackMarble: { name: 'Black marble', about: 'black marble', plain: true },
  terrazzo: { name: 'Terrazzo', about: 'terrazzo', plain: true },
  concrete: { name: 'Concrete', about: 'concrete, stone, plaster' },
  leather: { name: 'Leather', about: 'leather or vinyl' },
  linen: { name: 'Linen', about: 'woven cloth, wicker, rope' },
  velvet: { name: 'Velvet', about: 'velvet or thick cloth' },
  rubber: { name: 'Rubber', about: 'rubber' },
  mesh: { name: 'Wire mesh', about: 'wire you can see through: baskets, grilles' },
  leaf: { name: 'Leaves', about: 'leaves of a plant' },
  food: { name: 'Food', about: 'food on show' },
  light: { name: 'Lit up', about: 'a lamp, a lit sign, a screen that is on' },
}
export const MAX_SHAPES = 80 // of one thing as written
export const MAX_SOLIDS = 400 // of one thing as drawn, each copy counted
export const MAX_DETAIL = 60000 // triangles of one thing
export const PLAN_DETAIL = 1500000 // of all of them on a plan
export const PLAN_SHAPES = 6000 // written on a plan: what it weighs to send
export const MADE_ON = ['floor', 'top', 'wall', 'ceiling']
const FAR = 20000

const num = (v, lo = -FAR, hi = FAR) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const three = (p, lo, hi) => Array.isArray(p) && p.length === 3 && p.every(v => num(v, lo, hi))
const maybe = (v, fits) => v === undefined || fits(v)
const own = (table, k) => typeof k === 'string' && Object.hasOwn(table, k)

function isShape(s, parts) {
  if (!s || typeof s !== 'object' || !SHAPES.includes(s.kind) || !Number.isInteger(s.part) || !(s.part >= 0 && s.part < parts)) return false
  if (!three(s.at) || !three(s.size, 0) || !maybe(s.turn, t => three(t, -360, 360)) || !maybe(s.step, three)) return false
  if (!maybe(s.edge, e => num(e, 0, 2000)) || !maybe(s.top, t => num(t, 0, 4)) || !maybe(s.mirror, m => m === true) || !maybe(s.copies, n => Number.isInteger(n) && n >= 1 && n <= 100)) return false
  if (s.kind === 'turned') return Array.isArray(s.points) && s.points.length >= 2 && s.points.length <= 16 && s.points.every(p => Array.isArray(p) && p.length === 2 && num(p[0], 0) && num(p[1]))
  if (s.kind === 'cut') return Array.isArray(s.points) && s.points.length >= 3 && s.points.length <= 24 && s.points.every(p => Array.isArray(p) && p.length === 2 && p.every(v => num(v))) && s.size[2] > 0
  if (s.kind === 'pipe') return Array.isArray(s.points) && s.points.length >= 2 && s.points.length <= 16 && s.points.every(p => three(p)) && s.points.some((p, i) => i && p.some((v, k) => Math.abs(v - s.points[i - 1][k]) > 1)) && s.size[0] >= 1
  return s.points === undefined && s.size.every(v => v > 0)
}

/** Each solid there is to draw: a shape's copies and their other hands. */
export function solidsIn(made) {
  const out = []
  for (const s of made.shapes) {
    for (let i = 0; i < (s.copies || 1); i += 1) {
      const by = (s.step || [0, 0, 0]).map(v => v * i)
      const at = s.at.map((v, k) => v + by[k])
      const one = { kind: s.kind, part: s.part, at, size: s.size, turn: s.turn || [0, 0, 0], edge: s.edge || 0, top: s.top ?? 1, points: s.kind === 'pipe' ? s.points.map(p => p.map((v, k) => v + by[k])) : s.points }
      out.push(one)
      if (s.mirror) out.push({ ...one, at: [-at[0], at[1], at[2]], turn: [one.turn[0], -one.turn[1], -one.turn[2]], ...(s.kind === 'pipe' || s.kind === 'cut' ? { points: one.points.map(([x, ...rest]) => [-x, ...rest]) } : {}) })
    }
  }
  return out
}
/** How round things are drawn: around, and a pipe's along each length. */
export const ROUND = { round: 24, ball: [16, 10], turned: 28, pipe: [8, 4] }
const DETAIL = {
  box: s => (s.edge ? 108 : 12), round: () => ROUND.round * 4, ball: () => ROUND.ball[0] * (ROUND.ball[1] - 1) * 2,
  cut: s => 4 * s.points.length,
  turned: s => ROUND.turned * 2 * (s.points.length - 1), pipe: s => ROUND.pipe[0] * ROUND.pipe[1] * 2 * (s.points.length - 1),
}
const timesOf = s => (s.copies || 1) * (s.mirror ? 2 : 1)
/** How many triangles it is. */
export const detailOf = made => made.shapes.reduce((n, s) => n + DETAIL[s.kind](s) * timesOf(s), 0)

/** One that can be drawn: a plan and the group's list take nothing else. */
export function isMade(m) {
  if (!m || typeof m !== 'object' || !three(m.size, 1) || !maybe(m.on, on => MADE_ON.includes(on))) return false
  if (!Array.isArray(m.parts) || !m.parts.length || m.parts.length > MAX_PARTS) return false
  if (!m.parts.every(p => p && typeof p.name === 'string' && p.name.trim() && p.name.length <= 30 && own(MADE_OF, p.of) && (MADE_OF[p.of].plain ? p.colour === undefined : Number.isInteger(p.colour) && p.colour >= 0 && p.colour <= 0xffffff))) return false
  if (!Array.isArray(m.shapes) || !m.shapes.length || m.shapes.length > MAX_SHAPES || !m.shapes.every(s => isShape(s, m.parts.length))) return false
  return m.shapes.reduce((n, s) => n + timesOf(s), 0) <= MAX_SOLIDS && detailOf(m) <= MAX_DETAIL
}
/** What is wrong with a group's own things on a plan together, in words, or null: these and its models (model.js). Each is fine by itself. */
export function tooMuchMade(items) {
  const all = items.filter(i => i.kind === 'made').map(i => i.options.made)
  const models = items.reduce((n, i) => n + (i.kind === 'model' ? i.options.model.faces : 0), 0)
  if (all.reduce((n, m) => n + m.shapes.length, 0) <= PLAN_SHAPES && all.reduce((n, m) => n + detailOf(m), models) <= PLAN_DETAIL) return null
  return 'The things of your own on this plan have too much detail together. Remove some of them, or use simpler ones from the list.'
}

// ── How far they reach ───────────────────────────────────────────

const spin = (v, a, b, deg) => { const [c, s] = [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)]; const out = [...v]; out[a] = v[a] * c - v[b] * s; out[b] = v[a] * s + v[b] * c; return out }
/** Turned as three.js turns by its usual angles: about z, then y, then x. */
const turned = (v, [x, y, z]) => spin(spin(spin(v, 0, 1, z), 2, 0, y), 1, 2, x)

/** The points furthest out of one solid. */
function reach(s) {
  if (s.kind === 'pipe') { const r = s.size[0] / 2; return s.points.flatMap(p => [p.map(v => v - r), p.map(v => v + r)]) }
  if (s.kind === 'turned') {
    const [r, ups] = [Math.max(...s.points.map(p => p[0])), s.points.map(p => p[1])]
    return [-r, r].flatMap(x => [-r, r].flatMap(z => [Math.min(...ups), Math.max(...ups)].map(y => turned([x, y, z], s.turn).map((v, k) => v + s.at[k]))))
  }
  if (s.kind === 'cut') return s.points.flatMap(([x, y]) => [-1, 1].map(z => turned([x, y, z * s.size[2] / 2], s.turn).map((v, k) => v + s.at[k])))
  const wide = s.kind === 'ball' ? 1 : Math.max(1, s.top)
  const [w, h, d] = [s.size[0] * wide / 2, s.size[1] / 2, s.size[2] * wide / 2]
  // What is round reaches less far out than its corners when it is turned.
  const spots = s.kind === 'box' ? [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => { const k = (y > 0 ? s.top : 1) / wide; return [x * w * k, y * h, z * d * k] })))
    : s.kind === 'round' ? Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)]).flatMap(([x, z]) => [-1, 1].map(y => { const k = (y > 0 ? s.top : 1) / wide; return [x * w * k, y * h, z * d * k] }))
      : ballSpots(w, h, d)
  return spots.map(p => turned(p, s.turn).map((v, k) => v + s.at[k]))
}
const ballSpots = (w, h, d) => Array.from({ length: 16 }, (_, i) => i * Math.PI / 8).flatMap(a => [[Math.cos(a) * w, Math.sin(a) * h, 0], [Math.cos(a) * w, 0, Math.sin(a) * d], [0, Math.cos(a) * h, Math.sin(a) * d]])

/** From where to where all of it is: [[x, y, z], [x, y, z]]. */
export function boundsOf(made) {
  const all = solidsIn(made).flatMap(reach)
  return [Math.min, Math.max].map(f => [0, 1, 2].map(k => all.reduce((m, p) => f(m, p[k]), all[0][k])))
}

/** Whether it stands on legs: little of what it covers is at the floor, so no dark is laid under all of it. */
export function onLegs(made) {
  const [w, h, d] = made.size
  const low = solidsIn(made).map(reach).filter(p => Math.min(...p.map(v => v[1])) < h * 0.06)
  const covers = low.reduce((n, p) => n + (Math.max(...p.map(v => v[0])) - Math.min(...p.map(v => v[0]))) * (Math.max(...p.map(v => v[2])) - Math.min(...p.map(v => v[2]))), 0)
  return covers < w * d * 0.4
}

// ── What the model said, made ready ──────────────────────────────

const round = v => Math.round(v * 10) / 10
const hex = v => (/^#?[0-9a-f]{6}$/i.test(v || '') ? parseInt(String(v).replace('#', ''), 16) : null)
const said = (v, most) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, most) : '')
const nums = (p, n) => (Array.isArray(p) ? p : []).slice(0, n).map(Number)

/** One shape as it was answered, its empty fields left out; null when it can't be drawn. */
function shapeFrom(raw, parts) {
  const [at, size, turn, step] = [raw?.at, raw?.size, raw?.turn, raw?.step].map(p => nums(p, 3))
  const kind = SHAPES.includes(raw?.kind) ? raw.kind : null
  const [n, edge, top] = [raw?.copies, raw?.edge, raw?.top].map(Number)
  const line = kind === 'pipe' || kind === 'turned' || kind === 'cut'
  const s = {
    kind, part: Number.isInteger(raw?.part) && raw.part >= 0 && raw.part < parts ? raw.part : 0,
    at: at.length === 3 ? at.map(round) : [0, 0, 0],
    size: size.length === 3 ? size.map(v => round(Math.max(line ? 0 : 1, Math.abs(v)))) : [0, 0, 0],
    ...(turn.length === 3 && turn.some(v => v % 360) ? { turn: turn.map(v => round(v % 360)) } : {}),
    ...(kind === 'box' && edge > 0 ? { edge: round(edge) } : {}),
    ...((kind === 'round' || kind === 'box') && Number.isFinite(top) && top !== 1 ? { top: Math.max(0, Math.min(4, Math.round(top * 1000) / 1000)) } : {}),
    ...(line ? { points: (Array.isArray(raw.points) ? raw.points : []).slice(0, kind === 'cut' ? 24 : 16).map(p => nums(p, kind === 'pipe' ? 3 : 2).map((v, k) => round(kind === 'turned' && k === 0 ? Math.abs(v) : v))) } : {}),
    ...(raw?.mirror === true ? { mirror: true } : {}),
    ...(n > 1 && step.length === 3 && step.some(v => v) ? { copies: Math.min(100, Math.round(n)), step: step.map(round) } : {}),
  }
  // Only what is there twice is worth another hand: one in the middle would lie in itself.
  if (s.mirror && kind !== 'pipe' && kind !== 'cut' && Math.abs(s.at[0]) < 1 && !s.turn && !s.step?.[0]) delete s.mirror
  return isShape(s, parts) ? s : null
}

/**
 * What the model answered ({ parts, shapes }) as a thing of `size` [wide, high, deep]: what can't be
 * drawn is left out, what is too much for one thing dropped from its end, and the rest made to fill
 * its size, its foot at 0. null when nothing is left.
 */
export function madeFrom(raw, size, on = 'floor') {
  const parts = (Array.isArray(raw?.parts) ? raw.parts : []).slice(0, MAX_PARTS).map((p, i) => {
    const of = own(MADE_OF, p?.of) ? p.of : 'paint'
    return { name: said(p?.name, 30) || 'Part ' + (i + 1), of, ...(MADE_OF[of].plain ? {} : { colour: hex(p?.colour) ?? 0xb9bcc0 }) }
  })
  const shapes = []
  let [solids, detail] = [0, 0]
  for (const r of (Array.isArray(raw?.shapes) ? raw.shapes : []).slice(0, MAX_SHAPES)) {
    const s = shapeFrom(r, parts.length)
    if (!s) continue
    solids += timesOf(s)
    detail += DETAIL[s.kind](s) * timesOf(s)
    if (solids > MAX_SOLIDS || detail > MAX_DETAIL) break
    shapes.push(s)
  }
  if (!parts.length || !shapes.length) return null
  const made = fitted({ size, ...(on === 'floor' ? {} : { on }), parts, shapes }, size)
  return isMade(made) ? made : null
}

/**
 * The same shapes so that together they fill `size`, in the middle of it and with their foot at 0.
 * Sizes and places go with their axes; what is turned keeps its angle, so a second look corrects what that leaves.
 */
export function fitted(made, size) {
  let now = made
  for (let k = 0; k < 3; k += 1) {
    const [lo, hi] = boundsOf(now)
    const by = size.map((v, i) => (hi[i] - lo[i] > 0.5 ? v / (hi[i] - lo[i]) : 1))
    const mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]
    if (by.every(b => Math.abs(b - 1) < 0.002) && mid.every(m => Math.abs(m) < 0.5)) break
    // One that is the same on both sides stays so: its copies the other way round are measured from its middle.
    if (now.shapes.some(s => s.mirror)) mid[0] = 0
    now = { ...now, shapes: now.shapes.map(s => stretched(s, by, mid)) }
  }
  return { ...now, size: size.map(v => Math.max(1, round(v))) }
}
function stretched(s, by, mid) {
  const place = p => p.map((v, i) => round((v - mid[i]) * by[i]))
  // Along its own sides, a quarter turn taken into account.
  const own3 = [0, 1, 2].map(i => { const axis = turned([0, 1, 2].map(k => (k === i ? 1 : 0)), s.turn || [0, 0, 0]).map(Math.abs); return axis.reduce((n, a, k) => n + a * a * by[k], 0) })
  if (s.kind === 'pipe') return { ...s, points: s.points.map(place), size: s.size.map((v, i) => (i ? v : Math.max(1, round(v * Math.min(...by))))), ...(s.step ? { step: s.step.map((v, i) => round(v * by[i])) } : {}) }
  return {
    ...s, at: place(s.at), size: s.size.map((v, i) => (s.kind === 'turned' ? v : Math.max(0.5, round(v * own3[i])))),
    ...(s.edge ? { edge: round(s.edge * Math.min(...own3)) } : {}), ...(s.step ? { step: s.step.map((v, i) => round(v * by[i])) } : {}),
    ...(s.kind === 'turned' ? { points: s.points.map(([out, up]) => [round(out * (own3[0] + own3[2]) / 2), round(up * own3[1])]) } : {}),
    ...(s.kind === 'cut' ? { points: s.points.map(([x, y]) => [round(x * own3[0]), round(y * own3[1])]) } : {}),
  }
}

// ── As a thing of the list ───────────────────────────────────────

/** Where one is when it is put down, by what it stands on or hangs from: [bottom, top]. */
const HEIGHTS = { floor: h => [0, h], top: h => [900, 900 + h], wall: h => [Math.max(0, 1500 - h / 2), Math.max(0, 1500 - h / 2) + h], ceiling: h => [Math.max(0, 2700 - h), 2700] }
/** One of a group's own as the list has the others: what addThing() takes. */
export function madeThing(name, made) {
  return { key: 'own', kind: 'made', name, ...putOn(made.on || 'floor', made.size), options: { made } }
}
/** Where one `size` [wide, high, deep] goes when it is put down on, against or under `on`. */
export function putOn(on, size) {
  const [w, h, d] = size.map(Math.round)
  return { size: [Math.max(20, w), Math.max(10, d)], z: HEIGHTS[on](Math.max(5, h)).map(Math.round), ...onOf({ on, size }) }
}
/** What the list says of a thing in places.js's words: hangs, stands on something, nobody walks round it. */
function onOf({ on, size }) {
  if (on === 'wall') return { on, solid: false }
  if (on === 'top') return { on, solid: false }
  if (on === 'ceiling') return { on, solid: false, flush: true }
  return size[1] < 30 ? { solid: false } : {} // a rug
}
/** What a thing on a plan made of shapes is, as thingOf() says it of the others. */
export function madeOf(item) {
  const made = item.options?.made
  if (!made) return undefined
  return { ...madeThing('A thing of your own', made), parts: Object.fromEntries(made.parts.map((p, i) => ['p' + i, [p.name, ...(MADE_OF[p.of]?.wood ? ['wood'] : [])]])) }
}
