// The places on a floor plan that take one of the venue's devices, and which
// device is at each (docs/RESTAURANT_SCENE.md, The plan). One rule for the
// API, which checks what a place may be linked to, and the page, which draws
// it. A place's key is the thing's id on the plan, with ':n' for one of a row
// of menu screens and ':back' for a two sided kiosk's back, which is a kiosk of
// its own (slotsOf(), frame.js).

import { backOf, slotsOf } from './frame.js'
import { MAX_IN_A_ROW } from './plan.js'

// What each kind of thing takes: a kind of device, or 'screen' for a menu
// screen. An order number screen is a menu screen whose board shows numbers.
const TAKES = { till: 'terminal', kiosk: 'kiosk', screen: 'kds', menuScreens: 'screen', statusScreen: 'screen' }
const NAMES = { till: 'Till', kiosk: 'Kiosk', screen: 'Kitchen screen', menuScreens: 'Menu screens', statusScreen: 'Order number screen' }

/** [{ place, item, kind, takes, name, faces, level }], in the plan's order. */
export function placesOf(plan) {
  const out = []
  for (const i of plan.items || []) {
    if (!Object.hasOwn(TAKES, i.kind)) continue
    const at = { item: i.id, kind: i.kind, takes: TAKES[i.kind], name: i.name || NAMES[i.kind], faces: i.faces, level: i.level }
    if (i.kind === 'kiosk' && i.options?.sides === 2) {
      out.push({ ...at, place: i.id, name: at.name + ', front' }, { ...at, place: backOf(i.id), name: at.name + ', back' })
      continue
    }
    if (i.kind !== 'menuScreens') { out.push({ ...at, place: i.id }); continue }
    const n = Math.min(i.options?.count || 3, MAX_IN_A_ROW)
    for (let k = 1; k <= n; k += 1) out.push({ ...at, place: i.id + ':' + k, name: n > 1 ? `${at.name}, ${k} of ${n} from the left` : at.name })
  }
  return out
}

/**
 * Which device is at each place. `devices` are the venue's tills, kiosks,
 * kitchen screens and menu screens in their order: { id, takes, numbers }
 * (`numbers`: a menu screen whose board shows order numbers). `links` is
 * { place: device id }. A linked device is at its place; every place without
 * one takes the next device of its kind that has none.
 * Returns { at: { place: device }, linked: Set of places, rest: [device] }.
 */
export function placeDevices(plan, devices, links = {}) {
  const places = placesOf(plan)
  const at = {}
  const linked = new Set()
  const left = new Set(devices)
  for (const p of places) {
    const d = links[p.place] && devices.find(x => x.id === links[p.place] && x.takes === p.takes)
    if (!d || !left.has(d)) continue
    at[p.place] = d
    linked.add(p.place)
    left.delete(d)
  }
  const fits = (p, d) => d.takes === p.takes && (p.takes !== 'screen' || !!d.numbers === (p.kind === 'statusScreen'))
  // Kitchen screens on the walls that can be seen come first.
  const hidden = p => (p.kind === 'screen' && p.faces !== 'west' && p.faces !== 'south' ? 1 : 0)
  for (const p of places.filter(x => !at[x.place]).sort((a, b) => hidden(a) - hidden(b))) {
    const d = [...left].find(x => fits(p, x))
    if (d) { at[p.place] = d; left.delete(d) }
  }
  return { at, linked, rest: [...left] }
}

/**
 * What to link so that `put` ({ place: menu screen's id }) hangs there and
 * every other menu screen stays where it is seen now (`at`, from
 * placeDevices()): [{ place, screen_id }], a place for each. One that hung
 * somewhere else leaves its place to the one it pushed out.
 */
export function hang(plan, at, put) {
  const places = placesOf(plan).filter(p => p.takes === 'screen').map(p => p.place)
  const moved = new Set(Object.values(put))
  const out = Object.keys(put).map(p => at[p]?.id).filter(id => id && !moved.has(id))
  return places.map(place => {
    const now = at[place]?.id ?? null
    return { place, screen_id: put[place] ?? (moved.has(now) ? out.shift() ?? null : now) }
  })
}

/**
 * Where a wall's screens go when it is hung at `place` ({ place: screen id }),
 * side by side as they are on the wall ({ cols, rows, screens: [{ id, col }] }).
 * Null when the row of menu screens there has no room for it.
 */
export function wallAt(plan, place, wall) {
  const all = placesOf(plan).filter(p => p.takes === 'screen')
  const row = all.filter(p => p.item === all.find(x => x.place === place)?.item)
  if (wall.rows !== 1 || wall.cols < 2 || row.length < wall.cols) return null
  const from = Math.min(row.findIndex(p => p.place === place), row.length - wall.cols)
  return Object.fromEntries(wall.screens.filter(s => s.col < wall.cols).map(s => [row[from + s.col].place, s.id]))
}

/** The places in `links` ({ place, takes }) that `plan` has no fitting thing for: what a new plan would unlink. */
export function lostPlaces(plan, links) {
  const has = new Map(placesOf(plan).map(p => [p.place, p.takes]))
  return links.filter(l => has.get(l.place) !== l.takes).map(l => l.place)
}

/** How wide and tall the screen at a place is, in metres; null when nothing shows there. */
export function screenAt(plan, place) {
  const slot = slotsOf(plan).find(s => s.key === place)
  return slot ? { wide: slot.wide, tall: slot.tall } : null
}
