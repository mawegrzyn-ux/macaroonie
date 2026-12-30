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
//   frame   four bars round an opening: `size` its outside, `wall` how wide the bars are
//   tray    a floor and four sides open at the top: `size` its outside, `wall` how thick they are
//   bent    a sheet folded or curved along its width: `points` [forward, up] of `at` its line seen from
//           the side, size[0] wide and size[2] thick, `edge` how round its bends are
//   label   `text` flat on what is behind it, facing the front, as large as fits in size [wide, high]
// `turn` is degrees about x, y and z, z first. `mirror`: another one left for right. `copies`:
// so many in all, each `step` from the one before. `rows`: all of that so many times, each `apart`
// from the one before. making.js has Pepper look at what it built and put it right.

import { MAX_PARTS } from './sizes.js'

export const SHAPES = ['box', 'round', 'ball', 'turned', 'cut', 'pipe', 'frame', 'tray', 'bent', 'label']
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
export const MAX_LABELS = 6 // of one thing
export const PLAN_LABELS = 200 // different ones on a plan: each is a picture of its own
export const LABEL = 24 // letters
const FAR = 20000

const num = (v, lo = -FAR, hi = FAR) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const three = (p, lo, hi) => Array.isArray(p) && p.length === 3 && p.every(v => num(v, lo, hi))
const maybe = (v, fits) => v === undefined || fits(v)
const WORDS = /^[\p{L}\p{N} .,:!?&%+'/()°€£$-]+$/u
const isLabel = v => typeof v === 'string' && v.length <= LABEL && v.trim() === v && WORDS.test(v)
const own = (table, k) => typeof k === 'string' && Object.hasOwn(table, k)

function isShape(s, parts) {
  if (!s || typeof s !== 'object' || !SHAPES.includes(s.kind) || !Number.isInteger(s.part) || !(s.part >= 0 && s.part < parts)) return false
  if (!three(s.at) || !three(s.size, 0) || !maybe(s.turn, t => three(t, -360, 360)) || !maybe(s.step, three) || !maybe(s.apart, three)) return false
  if (!maybe(s.edge, e => num(e, 0, 2000)) || !maybe(s.top, t => num(t, 0, 4)) || !maybe(s.mirror, m => m === true) || !maybe(s.copies, n => Number.isInteger(n) && n >= 1 && n <= 100) || !maybe(s.rows, n => Number.isInteger(n) && n >= 1 && n <= 100)) return false
  if ((s.kind === 'label') !== (s.text !== undefined) || (s.kind === 'frame' || s.kind === 'tray') !== (s.wall !== undefined)) return false
  if (s.kind === 'turned') return Array.isArray(s.points) && s.points.length >= 2 && s.points.length <= 16 && s.points.every(p => Array.isArray(p) && p.length === 2 && num(p[0], 0) && num(p[1]))
  if (s.kind === 'cut') return Array.isArray(s.points) && s.points.length >= 3 && s.points.length <= 24 && s.points.every(p => Array.isArray(p) && p.length === 2 && p.every(v => num(v))) && s.size[2] > 0
  if (s.kind === 'pipe') return Array.isArray(s.points) && s.points.length >= 2 && s.points.length <= 16 && s.points.every(p => three(p)) && s.points.some((p, i) => i && p.some((v, k) => Math.abs(v - s.points[i - 1][k]) > 1)) && s.size[0] >= 1
  if (s.kind === 'bent') return Array.isArray(s.points) && s.points.length >= 2 && s.points.length <= 16 && s.points.every(p => Array.isArray(p) && p.length === 2 && p.every(v => num(v))) && s.points.every((p, i) => !i || Math.hypot(p[0] - s.points[i - 1][0], p[1] - s.points[i - 1][1]) > 0.05) && s.size[0] > 0 && s.size[2] > 0
  if (s.points !== undefined) return false
  if (s.kind === 'label') return isLabel(s.text) && s.size[0] > 0 && s.size[1] > 0 && !s.mirror
  if (s.kind === 'frame' || s.kind === 'tray') return num(s.wall, 0.5) && s.size.every(v => v > 0) && s.wall * 2 < Math.min(s.size[0], s.kind === 'frame' ? s.size[1] : s.size[2]) && (s.kind === 'frame' || s.wall < s.size[1])
  return s.size.every(v => v > 0)
}

/** The boxes a frame or a tray is made of: [middle, size] in its own frame. */
function boards({ kind, size: [w, h, d], wall: t }) {
  if (kind === 'frame') return [...[1, -1].map(k => [[0, k * (h - t) / 2, 0], [w, t, d]]), ...[1, -1].map(k => [[k * (w - t) / 2, 0, 0], [t, h - t * 2, d]])]
  return [[[0, (t - h) / 2, 0], [w, t, d]], ...[1, -1].map(k => [[0, t / 2, k * (d - t) / 2], [w, h - t, t]]), ...[1, -1].map(k => [[k * (w - t) / 2, t / 2, 0], [t, h - t, d - t * 2]])]
}
/** Each solid there is to draw: a shape's copies and their other hands, a frame or a tray as its boards. */
export function solidsIn(made) {
  const out = []
  const put = (one, mirror) => {
    out.push(one)
    if (mirror) out.push({ ...one, at: [-one.at[0], one.at[1], one.at[2]], turn: [one.turn[0], -one.turn[1], -one.turn[2]], ...(one.kind === 'pipe' || one.kind === 'cut' ? { points: one.points.map(([x, ...rest]) => [-x, ...rest]) } : {}) })
  }
  for (const s of made.shapes) {
    for (let i = 0; i < (s.copies || 1) * (s.rows || 1); i += 1) {
      const [along, row] = [i % (s.copies || 1), Math.floor(i / (s.copies || 1))]
      const by = [0, 1, 2].map(k => (s.step?.[k] || 0) * along + (s.apart?.[k] || 0) * row)
      const at = s.at.map((v, k) => v + by[k])
      const turn = s.turn || [0, 0, 0]
      if (s.wall) { for (const [mid, size] of boards(s)) put({ kind: 'box', part: s.part, at: turned(mid, turn).map((v, k) => v + at[k]), size, turn, edge: s.edge || 0, top: 1 }, s.mirror); continue }
      put({ kind: s.kind, part: s.part, at, size: s.size, turn, edge: s.edge || 0, top: s.top ?? 1, points: s.kind === 'pipe' ? s.points.map(p => p.map((v, k) => v + by[k])) : s.points, ...(s.text ? { text: s.text } : {}) }, s.mirror)
    }
  }
  return out
}
const BEND = 5 // pieces a rounded bend is drawn in
/** A bent sheet's outline seen from the side, [forward, up]: its line as thick as it is, its bends as round as they can be. */
export function ribbonOf({ points, edge, size: [, , thick] }) {
  const line = [points[0]]
  for (let i = 1; i < points.length - 1; i += 1) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]]
    const [u, v] = [a, c].map(p => { const l = Math.hypot(p[0] - b[0], p[1] - b[1]); return [(p[0] - b[0]) / l, (p[1] - b[1]) / l, l] })
    const half = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) / 2
    const back = half < 0.02 || half > 1.56 ? 0 : Math.min(edge / Math.tan(half), u[2] * 0.49, v[2] * 0.49)
    if (back < 0.5) { line.push(b); continue }
    const [p, q] = [u, v].map(w => [b[0] + w[0] * back, b[1] + w[1] * back])
    for (let k = 0; k <= BEND; k += 1) { const t = k / BEND; line.push([0, 1].map(n => (1 - t) ** 2 * p[n] + 2 * t * (1 - t) * b[n] + t * t * q[n])) }
  }
  line.push(points.at(-1))
  const sides = line.map((p, i) => {
    const ways = [line[i - 1] && [line[i - 1], p], line[i + 1] && [p, line[i + 1]]].filter(Boolean).map(([a, b]) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] })
    const mid = ways.reduce((n, w) => [n[0] + w[0] / ways.length, n[1] + w[1] / ways.length], [0, 0])
    const l = Math.max(0.35, mid[0] ** 2 + mid[1] ** 2) // a sharp fold's corner is cut short
    return [mid[0] / l * thick / 2, mid[1] / l * thick / 2]
  })
  return [...line.map((p, i) => [p[0] + sides[i][0], p[1] + sides[i][1]]), ...line.map((p, i) => [p[0] - sides[i][0], p[1] - sides[i][1]]).reverse()]
}
/** How round things are drawn: around, and a pipe's along each length. */
export const ROUND = { round: 24, ball: [16, 10], turned: 28, pipe: [8, 4] }
const DETAIL = {
  box: s => (s.edge ? 108 : 12), round: () => ROUND.round * 4, ball: () => ROUND.ball[0] * (ROUND.ball[1] - 1) * 2,
  cut: s => 4 * s.points.length, frame: s => 4 * (s.edge ? 108 : 12), tray: s => 5 * (s.edge ? 108 : 12), label: () => 2,
  bent: s => 8 * (s.edge ? 2 + (s.points.length - 2) * (BEND + 1) : s.points.length),
  turned: s => ROUND.turned * 2 * (s.points.length - 1), pipe: s => ROUND.pipe[0] * ROUND.pipe[1] * 2 * (s.points.length - 1),
}
const timesOf = s => (s.copies || 1) * (s.rows || 1) * (s.mirror ? 2 : 1)
const solidsOf = s => timesOf(s) * ({ frame: 4, tray: 5 }[s.kind] || 1)
/** How many triangles it is. */
export const detailOf = made => made.shapes.reduce((n, s) => n + DETAIL[s.kind](s) * timesOf(s), 0)

/** One that can be drawn: a plan and the group's list take nothing else. */
export function isMade(m) {
  if (!m || typeof m !== 'object' || !three(m.size, 1) || !maybe(m.on, on => MADE_ON.includes(on))) return false
  if (!Array.isArray(m.parts) || !m.parts.length || m.parts.length > MAX_PARTS) return false
  if (!m.parts.every(p => p && typeof p.name === 'string' && p.name.trim() && p.name.length <= 30 && own(MADE_OF, p.of) && (MADE_OF[p.of].plain ? p.colour === undefined : Number.isInteger(p.colour) && p.colour >= 0 && p.colour <= 0xffffff))) return false
  if (!Array.isArray(m.shapes) || !m.shapes.length || m.shapes.length > MAX_SHAPES || !m.shapes.every(s => isShape(s, m.parts.length))) return false
  if (m.shapes.filter(s => s.kind === 'label').length > MAX_LABELS) return false
  return m.shapes.reduce((n, s) => n + solidsOf(s), 0) <= MAX_SOLIDS && detailOf(m) <= MAX_DETAIL
}
/** What is wrong with a group's own things on a plan together, in words, or null: these and its models (model.js). Each is fine by itself. */
export function tooMuchMade(items) {
  const all = items.filter(i => i.kind === 'made').map(i => i.options.made)
  const models = items.reduce((n, i) => n + (i.kind === 'model' ? i.options.model.faces : 0), 0)
  const labels = new Set(all.flatMap(m => m.shapes.flatMap(s => (s.text ? [s.text + '|' + m.parts[s.part].colour] : []))))
  if (labels.size <= PLAN_LABELS && all.reduce((n, m) => n + m.shapes.length, 0) <= PLAN_SHAPES && all.reduce((n, m) => n + detailOf(m), models) <= PLAN_DETAIL) return null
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
  if (s.kind === 'bent') return ribbonOf(s).flatMap(([z, y]) => [-1, 1].map(x => turned([x * s.size[0] / 2, y, z], s.turn).map((v, k) => v + s.at[k])))
  if (s.kind === 'cut') return s.points.flatMap(([x, y]) => [-1, 1].map(z => turned([x, y, z * s.size[2] / 2], s.turn).map((v, k) => v + s.at[k])))
  const wide = s.kind === 'ball' ? 1 : Math.max(1, s.top)
  const [w, h, d] = [s.size[0] * wide / 2, s.size[1] / 2, s.size[2] * wide / 2]
  // What is round reaches less far out than its corners when it is turned.
  const spots = s.kind === 'box' || s.kind === 'label' ? [-1, 1].flatMap(x => [-1, 1].flatMap(y => [-1, 1].map(z => { const k = (y > 0 ? s.top : 1) / wide; return [x * w * k, y * h, z * d * k] })))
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

/** How thick the boards of a frame or a tray can be: never so thick that nothing is open. */
const walledBy = (kind, [w, h, d], wall) => Math.max(0.5, round(Math.min(wall, Math.min(w, kind === 'frame' ? h : d) * 0.45, kind === 'tray' ? h * 0.9 : Infinity)))
/** One shape as it was answered, its empty fields left out; null when it can't be drawn. */
function shapeFrom(raw, parts) {
  const [at, size, turn, step, apart] = [raw?.at, raw?.size, raw?.turn, raw?.step, raw?.apart].map(p => nums(p, 3))
  const kind = SHAPES.includes(raw?.kind) ? raw.kind : null
  const [n, edge, top, rows, wall] = [raw?.copies, raw?.edge, raw?.top, raw?.rows, raw?.wall].map(Number)
  const line = ['pipe', 'turned', 'cut', 'bent'].includes(kind)
  const walled = kind === 'frame' || kind === 'tray'
  const flat = kind === 'label'
  const s = {
    kind, part: Number.isInteger(raw?.part) && raw.part >= 0 && raw.part < parts ? raw.part : 0,
    at: at.length === 3 ? at.map(round) : [0, 0, 0],
    size: size.length === 3 ? size.map(v => round(Math.max(line || flat ? 0 : 1, Math.abs(v)))) : [0, 0, 0],
    ...(turn.length === 3 && turn.some(v => v % 360) ? { turn: turn.map(v => round(v % 360)) } : {}),
    ...((kind === 'box' || walled || kind === 'bent') && edge > 0 ? { edge: round(edge) } : {}),
    ...((kind === 'round' || kind === 'box') && Number.isFinite(top) && top !== 1 ? { top: Math.max(0, Math.min(4, Math.round(top * 1000) / 1000)) } : {}),
    ...(walled ? { wall: walledBy(kind, size, Math.abs(wall) || 20) } : {}),
    ...(flat ? { text: said(raw?.text, 60).replace(/[^\p{L}\p{N} .,:!?&%+'/()°€£$-]/gu, '').replace(/\s+/g, ' ').slice(0, LABEL).trim() } : {}),
    ...(line ? { points: (Array.isArray(raw.points) ? raw.points : []).slice(0, kind === 'cut' ? 24 : 16).map(p => nums(p, kind === 'pipe' ? 3 : 2).map((v, k) => round(kind === 'turned' && k === 0 ? Math.abs(v) : v))) } : {}),
    ...(raw?.mirror === true && !flat ? { mirror: true } : {}),
    ...(n > 1 && step.length === 3 && step.some(v => v) ? { copies: Math.min(100, Math.round(n)), step: step.map(round) } : {}),
    ...(rows > 1 && apart.length === 3 && apart.some(v => v) ? { rows: Math.min(100, Math.round(rows)), apart: apart.map(round) } : {}),
  }
  // Only what is there twice is worth another hand: one in the middle would lie in itself.
  if (s.mirror && kind !== 'pipe' && kind !== 'cut' && Math.abs(s.at[0]) < 1 && !s.turn && !s.step?.[0] && !s.apart?.[0]) delete s.mirror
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
  let [solids, detail, labels] = [0, 0, 0]
  for (const r of (Array.isArray(raw?.shapes) ? raw.shapes : []).slice(0, MAX_SHAPES)) {
    const s = shapeFrom(r, parts.length)
    if (!s || (s.kind === 'label' && (labels += 1) > MAX_LABELS)) continue
    solids += solidsOf(s)
    detail += DETAIL[s.kind](s) * timesOf(s)
    if (solids > MAX_SOLIDS || detail > MAX_DETAIL) break
    shapes.push(s)
  }
  if (!parts.length || !shapes.length) return null
  const made = fitted({ size, ...(on === 'floor' ? {} : { on }), parts, shapes }, size)
  return isMade(made) ? made : null
}

/** A thing as the model is told of it: colours as #rrggbb, each shape by its number `n`. */
export const asSaid = made => ({ parts: made.parts.map(p => ({ ...p, ...(p.colour === undefined ? {} : { colour: '#' + p.colour.toString(16).padStart(6, '0') }) })), shapes: made.shapes.map((s, n) => ({ n, ...s })) })
/**
 * What the model wants different ({ parts, shapes, drop }) done to what it built: a shape with the
 * number `n` of one there takes its place, any other is new, `drop` numbers go. The thing in
 * `size`, or null when that says nothing or leaves nothing.
 */
export function amended(made, raw, size) {
  const was = asSaid(made)
  const [shapes, off] = [Array.isArray(raw?.shapes) ? raw.shapes : [], new Set(Array.isArray(raw?.drop) ? raw.drop : [])]
  const parts = Array.isArray(raw?.parts) && raw.parts.length >= was.parts.length ? raw.parts : was.parts
  const there = n => Number.isInteger(n) && n >= 0 && n < was.shapes.length
  const instead = new Map(shapes.filter(s => there(s?.n) && shapeFrom(s, parts.length)).map(s => [s.n, s]))
  const next = madeFrom({ parts, shapes: [...was.shapes.flatMap((s, n) => (instead.has(n) ? [instead.get(n)] : off.has(n) ? [] : [s])), ...shapes.filter(s => !there(s?.n))] }, size, made.on)
  return next && JSON.stringify({ ...next, on: 0 }) !== JSON.stringify({ ...made, on: 0 }) ? next : null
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
  const steps = Object.fromEntries(['step', 'apart'].filter(k => s[k]).map(k => [k, s[k].map((v, i) => round(v * by[i]))]))
  if (s.kind === 'pipe') return { ...s, points: s.points.map(place), size: s.size.map((v, i) => (i ? v : Math.max(1, round(v * Math.min(...by))))), ...steps }
  return {
    ...s, at: place(s.at), size: s.size.map((v, i) => (s.kind === 'turned' || !v ? v : Math.max(0.5, round(v * own3[i])))),
    ...(s.edge ? { edge: round(s.edge * Math.min(...own3)) } : {}), ...(s.wall ? { wall: walledBy(s.kind, s.size.map((v, i) => v * own3[i]), s.wall * Math.min(...own3)) } : {}), ...steps,
    ...(s.kind === 'turned' ? { points: s.points.map(([out, up]) => [round(out * (own3[0] + own3[2]) / 2), round(up * own3[1])]) } : {}),
    ...(s.kind === 'cut' ? { points: s.points.map(([x, y]) => [round(x * own3[0]), round(y * own3[1])]) } : {}),
    ...(s.kind === 'bent' ? { points: s.points.map(([z, y]) => [round(z * own3[2]), round(y * own3[1])]).filter((p, i, all) => !i || p.some((v, k) => v !== all[i - 1][k])) } : {}),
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
