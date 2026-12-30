// The things of a group's own in the store designer's list
// (docs/RESTAURANT_SCENE.md 21), kept in scene_things: each as the list has the
// others, with a small picture of it. Pure.

import { isPart } from './finishes.js'
import { MADE_ON, isMade } from './made.js'
import { isOwnModel } from './model.js'
import { isNeon } from './neon.js'

export const MAX_OWN = 100 // a group's
export const OWN_NAME = 60
const MAX_PICTURE = 60000
const only = (o, keys) => Object.keys(o).every(k => keys.includes(k))
// What each kind keeps in its options, and nothing else.
const KINDS = { made: o => only(o, ['made']) && isMade(o.made), model: o => only(o, ['model']) && isOwnModel(o.model), neonPicture: o => only(o, ['image', 'look']) && isNeon(o) && (o.look === undefined || (!!o.look && only(o.look, ['all']) && isPart(o.look.all))) }

const span = (v, lo, hi) => Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n >= lo && n <= hi)

/** A thing that may be kept: what addThing() puts on a plan, less its name and key. */
export function isOwnThing(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t) || !Object.hasOwn(KINDS, t.kind) || !only(t, ['kind', 'size', 'z', 'on', 'solid', 'flush', 'options'])) return false
  if (!span(t.size, 10, 20000) || !span(t.z, 0, 12000) || t.z[1] <= t.z[0]) return false
  if (![undefined, false].includes(t.solid) || ![undefined, true].includes(t.flush) || !(t.on === undefined || (MADE_ON.includes(t.on) && t.on !== 'floor'))) return false
  return !!t.options && typeof t.options === 'object' && KINDS[t.kind](t.options)
}
/** Its picture: one that holds itself, so it can't point anywhere. */
export const isOwnPicture = v => typeof v === 'string' && v.length <= MAX_PICTURE && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(v)
/** A row of the group's list as the designer's list has a thing. */
export const ownThing = row => ({ ...row.thing, key: 'own:' + row.id, name: row.name, picture: row.picture })
