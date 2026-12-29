// The things of a group's own in the store designer's list
// (docs/RESTAURANT_SCENE.md 21), kept in scene_things: each as the list has the
// others, with a small picture of it. Pure.

import { MADE_ON, isMade } from './made.js'
import { isOwnModel } from './model.js'

export const MAX_OWN = 100 // a group's
export const OWN_NAME = 60
const MAX_PICTURE = 60000
const KINDS = { made: isMade, model: isOwnModel } // each is its options' only field

const span = (v, lo, hi) => Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n >= lo && n <= hi)
const only = (o, keys) => Object.keys(o).every(k => keys.includes(k))

/** A thing that may be kept: what addThing() puts on a plan, less its name and key. */
export function isOwnThing(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t) || !Object.hasOwn(KINDS, t.kind) || !only(t, ['kind', 'size', 'z', 'on', 'solid', 'flush', 'options'])) return false
  if (!span(t.size, 10, 20000) || !span(t.z, 0, 12000) || t.z[1] <= t.z[0]) return false
  if (![undefined, false].includes(t.solid) || ![undefined, true].includes(t.flush) || !(t.on === undefined || (MADE_ON.includes(t.on) && t.on !== 'floor'))) return false
  return !!t.options && typeof t.options === 'object' && only(t.options, [t.kind]) && KINDS[t.kind](t.options[t.kind])
}
/** Its picture: one that holds itself, so it can't point anywhere. */
export const isOwnPicture = v => typeof v === 'string' && v.length <= MAX_PICTURE && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(v)
/** A row of the group's list as the designer's list has a thing. */
export const ownThing = row => ({ ...row.thing, key: 'own:' + row.id, name: row.name, picture: row.picture })
