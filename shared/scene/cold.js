// Cold rooms: a fridge or a freezer to walk into, how cold it is set, and one that is
// reached through another (docs/RESTAURANT_SCENE.md, 26). How one is built: coldRoomOf()
// in frame.js.
//
//   coldOf(item)      { freezer, temp }: which it is, and what it is set to in degrees
//   coldWays(plan)    the plan with every cold room open where another's door comes out in it

import { coldRoomOf, frameOf, heightsOf } from './frame.js'
import { MAX_COLD_WAYS } from './sizes.js'

/** What each is set to when nobody typed another. */
export const COLD = { fridge: 3, freezer: -18 }

export function coldOf(item) {
  const freezer = item.options?.cold === 'freezer'
  return { freezer, temp: item.options?.temp ?? COLD[freezer ? 'freezer' : 'fridge'] }
}

const NEAR = 0.15 // how far apart two still stand against each other, in metres
const isCold = i => i.kind === 'coldRoom' && !i.outline && !i.lean && !i.tip && coldRoomOf(i).open
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]

/** Where another's door comes out in this one: { side, at, wide } in millimetres along that side, or null. */
function wayInto(item, other) {
  if (item.level !== other.level || Math.abs(heightsOf(item)[0] - heightsOf(other)[0]) > 0.3) return null
  const [f, o] = [frameOf(item), frameOf(other)]
  const { door, at } = coldRoomOf(other)
  const by = [0, 1].map(k => o.mid[k] + o.right[k] * at + o.n[k] * o.size[1] / 2 - f.mid[k])
  const [along, out] = [dot(by, f.right), dot(by, f.n)]
  const [w, d] = f.size
  const side = [['back', out + d / 2, dot(o.n, f.n)], ['left', along + w / 2, dot(o.n, f.right)], ['right', along - w / 2, -dot(o.n, f.right)]].find(([, far, looks]) => Math.abs(far) < NEAR && looks > 0.98)?.[0]
  if (!side) return null
  const [mid, long] = side === 'back' ? [along, w] : [out, d]
  // Only where the whole door is in this one's wall, between its corners.
  return Math.abs(mid) + door / 2 < long / 2 - coldRoomOf(item).wall ? { side, at: Math.round(mid * 1000), wide: Math.round(door * 1000) } : null
}

export function coldWays(plan) {
  const rooms = plan.items.filter(isCold)
  let changed = false
  const items = plan.items.map(i => {
    if (i.kind !== 'coldRoom') return i
    const { ways: was, ...options } = i.options || {}
    const ways = isCold(i) ? rooms.filter(r => r.id !== i.id).map(r => wayInto(i, r)).filter(Boolean).slice(0, MAX_COLD_WAYS) : []
    if (JSON.stringify(was || []) === JSON.stringify(ways)) return i
    changed = true
    return { ...i, options: ways.length ? { ...options, ways } : options }
  })
  return changed ? { ...plan, items } : plan
}
