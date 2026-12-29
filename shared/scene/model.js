// A 3D model of a group's own, from a GLB file (docs/RESTAURANT_SCENE.md 23).
// The designer reads the file in the browser and makes it small (designer/glb.js);
// what is kept and drawn is this: a head in JSON, then its shapes and pictures, as
// the things of scene/things/files are. A plan holds only its id, so the API has the
// last word on whose it is. Pure.
//
//   model   { size: [wide, high, deep], looks: [...], sets: [...] }, metres, y up, its front to +z
//   looks   { colour, normal, rough, glow: a picture's bytes, each or none; roughness, metalness,
//           metal: `rough` says that too, lit: the colour it shines in, clear: how solid it is, 0 to 1,
//           cut: its picture has holes, both: seen from behind too }
//   sets    triangles of one look: { look, at, normal, uv + where or neither, index, and paint
//           (one colour) or dye (one a point) }
//
// Places and spots on the pictures are 16 bits across all there is of them, directions
// two bytes folded onto a square, colours as on a screen.

import { MADE_ON, putOn } from './made.js'

export const MAX_FACES = 30000 // triangles of one model as kept
export const MAX_LOOKS = 24
const MAX_SETS = 48
const MAX_POINTS = 65535 // of a set: what 16 bits count
export const MAX_KEPT = 4 * 1024 * 1024 // bytes of one as kept
export const MAX_SENT = 16 * 1024 * 1024 // as sent, its pictures not packed yet
export const MAX_MODELS = 100 // a group's
export const PLAN_MODELS = 30 // different ones on a plan: each is fetched whole
export const PICTURES = ['colour', 'normal', 'rough', 'glow']
const NUMBERS = { roughness: [0, 1], metalness: [0, 1], clear: [0, 1], lit: [0, 0xffffff] }
const SWITCHES = ['metal', 'cut', 'both']

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const count = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi

/** The bytes of a model: what is kept. */
export function packModel({ size, looks, sets }) {
  const blocks = []
  let end = 0
  const put = list => {
    const bytes = new Uint8Array(list.buffer, list.byteOffset, list.byteLength)
    const start = end
    blocks.push([start, bytes])
    end += bytes.length + (-bytes.length & 3)
    return start
  }
  const head = {
    size,
    looks: looks.map(l => ({ ...Object.fromEntries([...Object.keys(NUMBERS), ...SWITCHES].filter(k => l[k] !== undefined).map(k => [k, l[k]])), ...Object.fromEntries(PICTURES.filter(k => l[k]).map(k => [k, [put(l[k]), l[k].length]])) })),
    sets: sets.map(s => ({
      look: s.look, points: s.at.length / 3, faces: s.index.length / 3, at: put(s.at), normal: put(s.normal), index: put(s.index),
      ...(s.where ? { uv: s.uv, where: put(s.where) } : {}), ...(s.dye ? { dye: put(s.dye) } : { paint: s.paint }),
    })),
  }
  const words = new TextEncoder().encode(JSON.stringify(head))
  const long = words.length + (-(words.length + 4) & 3)
  const out = new Uint8Array(4 + long + end).fill(32, 4, 4 + long)
  new DataView(out.buffer).setUint32(0, long, true)
  out.set(words, 4)
  for (const [at, bytes] of blocks) out.set(bytes, 4 + long + at)
  return out
}

/** What the bytes hold, each list its own; null for anything that isn't one that can be drawn. */
export function openModel(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 16 || bytes.length > MAX_SENT) return null
  const long = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true)
  if (long > 100000 || 4 + long > bytes.length) return null
  let head
  try { head = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(4, 4 + long))) } catch { return null }
  const from = 4 + long
  const take = (at, n, Kind) => {
    if (!count(at, 0, bytes.length) || at % 4 || from + at + n * Kind.BYTES_PER_ELEMENT > bytes.length) throw new Error('outside')
    return new Kind(bytes.slice(from + at, from + at + n * Kind.BYTES_PER_ELEMENT).buffer)
  }
  try {
    const { size, looks, sets } = head
    if (!Array.isArray(size) || size.length !== 3 || !size.every(v => num(v, 1e-6, 1e6))) return null
    if (!Array.isArray(looks) || !count(looks.length, 1, MAX_LOOKS) || !Array.isArray(sets) || !count(sets.length, 1, MAX_SETS)) return null
    const seen = looks.map(l => {
      const out = {}
      for (const [k, [lo, hi]] of Object.entries(NUMBERS)) if (l[k] !== undefined) { if (!num(l[k], lo, hi)) throw new Error(k); out[k] = k === 'lit' ? Math.round(l[k]) : l[k] }
      for (const k of SWITCHES) if (l[k] === true) out[k] = true
      for (const k of PICTURES) if (l[k] !== undefined) { if (!Array.isArray(l[k]) || !count(l[k][1], 8, bytes.length)) throw new Error(k); out[k] = take(l[k][0], l[k][1], Uint8Array) }
      return out
    })
    let faces = 0
    const shapes = sets.map(s => {
      if (!count(s.look, 0, seen.length - 1) || !count(s.points, 3, MAX_POINTS) || !count(s.faces, 1, MAX_FACES)) throw new Error('set')
      faces += s.faces
      const index = take(s.index, s.faces * 3, Uint16Array)
      if (index.some(i => i >= s.points)) throw new Error('index')
      const out = { look: s.look, at: take(s.at, s.points * 3, Uint16Array), normal: take(s.normal, s.points * 2, Int8Array), index }
      if (s.where !== undefined) {
        if (!Array.isArray(s.uv) || s.uv.length !== 4 || !s.uv.every(v => num(v, -1e4, 1e4))) throw new Error('uv')
        Object.assign(out, { uv: s.uv, where: take(s.where, s.points * 2, Uint16Array) })
      }
      if (s.dye !== undefined) out.dye = take(s.dye, s.points * 3, Uint8Array)
      else if (count(s.paint, 0, 0xffffff)) out.paint = s.paint
      else throw new Error('paint')
      return out
    })
    return faces <= MAX_FACES ? { size, looks: seen, sets: shapes, faces } : null
  } catch { return null }
}

// ── As a thing on a plan ─────────────────────────────────────────

/** What a plan and the group's list say of one: { id, faces, on }. */
export const isOwnModel = m => !!m && typeof m === 'object' && Object.keys(m).every(k => ['id', 'faces', 'on'].includes(k))
  && typeof m.id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(m.id) && count(m.faces, 1, MAX_FACES) && (m.on === undefined || MADE_ON.includes(m.on))
/** One as the list has the others: what addThing() takes. `size`: [wide, high, deep] in millimetres. */
export const ownModelThing = (name, { id, faces }, size, on = 'floor') => ({ key: 'own', kind: 'model', name, ...putOn(on, size), options: { model: { id, faces, ...(on === 'floor' ? {} : { on }) } } })
/** What a thing on a plan that is one is, as thingOf() says it of the others. */
export const ownModelOf = item => (item.options?.model ? { ...ownModelThing('A 3D model of your own', item.options.model, [600, 600, 600], item.options.model.on) } : undefined)
/** The ids on a plan, or in things of the list, each once. */
export const modelsOn = items => [...new Set((items || []).filter(i => i?.kind === 'model').map(i => i.options?.model?.id).filter(Boolean))]
