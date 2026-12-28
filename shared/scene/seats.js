// The seats that come with a table (docs/RESTAURANT_SCENE.md 16): how many go
// round it, where each stands and what may be coloured of them. A table keeps
// options.seats and options.chair, and its own size is the table's alone; what it
// covers on the floor is both (footprintOf(), frame.js). Metres, in the table's own
// frame: x along its front, z out of its front. Pure.

import { GROUPS, thingOf } from './things.js'

const EACH = 0.58 // of a table's edge for one person
const TUCKED = 0.16 // of a seat is under the table
const HIGH = 950 // a table from here up takes high stools

const all = GROUPS.flatMap(g => g.things)
const LOW = ['paddedChair', 'woodenChair', 'plasticChair', 'metalChair', 'mouldedChair', 'slatStool']
const TALL = ['highStool', 'roundStool']
export const CHAIRS = [...LOW, ...TALL]
export const thingFor = kind => all.find(t => t.kind === kind)

export const takesSeats = item => !!thingOf(item)?.seats
/** The kinds that suit how high it is, as { value, label }. */
export const chairsFor = item => ((item.z?.[1] ?? 750) >= HIGH ? TALL : LOW).map(value => ({ value, label: thingFor(value).name }))
/** The kind round it: the one picked, while it suits how high the table is now. */
export function chairOf(item) {
  const fit = chairsFor(item)
  return fit.some(c => c.value === item.options?.chair) ? item.options.chair : fit[0].value
}

/** The most that go round it, by its size (metres). */
export function mostSeats(item, [w, d]) {
  const how = thingOf(item)?.seats
  if (!how) return 0
  if (how === 'round') return Math.max(1, Math.min(12, Math.floor(Math.PI * (Math.min(w, d) + 0.35) / EACH / 1.15)))
  const along = Math.max(1, Math.floor(w / EACH))
  return Math.min(24, how === 'front' ? along : along * 2 + (d >= EACH ? 2 : 0))
}

/** Where each seat is: [{ x, z, turn }], `turn` the angle its front looks, 0 being out of the table's own front. */
export function seatsOf(item, size) {
  const n = Math.min(item.options?.seats || 0, mostSeats(item, size))
  if (!n) return []
  const [w, d] = size
  const chair = thingFor(chairOf(item))
  const out = chair.size[1] / 2000 - TUCKED
  const how = thingOf(item).seats
  if (how === 'round') {
    return Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2; const r = Math.min(w, d) / 2 + out; return { x: Math.sin(a) * r, z: Math.cos(a) * r, turn: a + Math.PI } })
  }
  const along = Math.max(1, Math.floor(w / EACH))
  // The two long sides in turn, then its ends; a square one a side at a time.
  const square = how === 'round about' && d >= EACH && w / d < 1.25
  const ends = how === 'front' ? 0 : Math.max(0, n - (square ? Math.min(n, 2) : along * 2))
  const sides = n - Math.min(ends, 2)
  const front = how === 'front' ? sides : Math.ceil(sides / 2)
  const row = (count, z, turn) => Array.from({ length: count }, (_, i) => ({ x: ((i + 0.5) / count - 0.5) * w, z, turn }))
  return [
    ...row(front, d / 2 + out, Math.PI),
    ...row(sides - front, -d / 2 - out, 0),
    ...[[1, -Math.PI / 2], [-1, Math.PI / 2]].slice(0, Math.min(ends, 2)).map(([s, turn]) => ({ x: s * (w / 2 + out), z: 0, turn })),
  ]
}

/** What it covers with its seats, in its own frame: [left, right, back, front]. */
export function reachWith(item, size) {
  const seats = seatsOf(item, size)
  const [w, d] = size.map(v => v / 2)
  if (!seats.length) return [-w, w, -d, d]
  const [cw, cd] = thingFor(chairOf(item)).size.map(v => v / 2000)
  const over = seats.map(({ x, z, turn }) => { const [c, s] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))]; return { x, z, a: cw * c + cd * s, b: cw * s + cd * c } })
  return [Math.min(-w, ...over.map(o => o.x - o.a)), Math.max(w, ...over.map(o => o.x + o.a)), Math.min(-d, ...over.map(o => o.z - o.b)), Math.max(d, ...over.map(o => o.z + o.b))]
}

const CHAIR = 'chair-' // before a part's name when it is the seats', in options.look
/** What of a thing can have a colour: { key: [label, 'wood' when woods suit it] }, its seats' parts with it. */
export function partsOf(item) {
  const own = thingOf(item)?.parts || {}
  if (!takesSeats(item) || !item.options?.seats) return own
  const parts = Object.entries(thingFor(chairOf(item)).parts || {})
  return { ...own, ...Object.fromEntries(parts.map(([k, [label, wood]]) => [CHAIR + k, [parts.length > 1 ? 'Chairs: ' + label.toLowerCase() : 'Chairs', wood]])) }
}
/** The colours of its seats, as a seat by itself has them. */
export const chairLook = item => Object.fromEntries(Object.entries(item.options?.look || {}).filter(([k]) => k.startsWith(CHAIR)).map(([k, v]) => [k.slice(CHAIR.length), v]))
