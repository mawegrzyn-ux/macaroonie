// A look for a whole room in one tap (docs/RESTAURANT_SCENE.md 19): what its floor,
// walls and ceiling are made of, and the colours of its seats, tables, counters and
// lamps. A style is only a set of finishes (finishes.js) and parts (seats.js, partsOf()):
// once put on, each can be changed as any other. Nothing is moved, added or
// taken away. Pure.
//
//   floor, zone    of the room, and of a piece of floor in it that is laid otherwise
//   wall, band, foot, ceiling   as rooms and walls have them
//   chair          the seats that come with its tables, where they fit
//   parts          a colour or a surface by the part's name; `all` is a thing of one colour
//
// ACCENT is the style's own strong colour, or the brand's when that is asked for.

import { isWallPiece } from './piece.js'
import { FRESH } from './finishes.js'
import { onLevel } from './floor.js'
import { changeRoom, changeWall, thingsIn, wallsOf } from './rooms.js'
import { chairsFor, partsOf, takesSeats } from './seats.js'
import { STUFFS, stuffsFor } from './stuffs.js'
import { thingOf } from './things.js'

export const ACCENT = 'accent'
const tiles = more => ({ ...FRESH.tiles('wall'), ...more })
const floorTiles = more => ({ ...FRESH.tiles('floor'), ...more })
const paint = colour => ({ sort: 'paint', colour })
const boards = of => ({ ...FRESH.boards('floor'), of, colour: of === 'walnut' ? 0x5d3f2b : 0xb98a56 })
const band = (finish, up, trim) => ({ from: 0, up, finish, trim })
const of = (name, colour) => (colour == null ? { of: name } : { of: name, colour })

export const STYLES = [
  { key: 'diner', name: 'Diner', accent: 0xb3202a,
    floor: floorTiles({ size: [300, 300], joint: 2, bond: 'check', colour: 0xf0ede5, second: 0x26262a, grout: 0x8d8a84, shine: 'gloss' }),
    wall: paint(0xf0ebe0), band: band(tiles({ colour: ACCENT, grout: 0xd8d2c4 }), 1100, 'steel'), foot: 'steel', ceiling: { look: 'panels' }, chair: 'paddedChair',
    parts: { seat: of('quilted', ACCENT), frame: 0xc6cbd0, top: 0xf2f0ea, base: 0xb4babf, front: ACCENT, shade: ACCENT, all: ACCENT, wood: of('walnut'), pot: 0xf2f0ea, cloth: ACCENT } },
  { key: 'coffee', name: 'Coffee house', accent: 0x2f4a3c,
    floor: boards('oak'), wall: paint(0xe9e0d0), band: band({ ...FRESH.boards('wall'), colour: ACCENT }, 1200, 'wood'), foot: 'wood', ceiling: { look: 'plaster' }, chair: 'woodenChair',
    parts: { seat: of('leather', 0x7a4a2f), frame: 0x3a2a20, top: of('walnut'), base: 0x26262b, front: ACCENT, shade: ACCENT, all: 0x8f5f38, wood: of('oak'), pot: 0xb9b4aa, cloth: ACCENT } },
  { key: 'fast', name: 'Fast food', accent: 0xe2682a,
    floor: { sort: 'stuff', of: 'terrazzo' }, wall: paint(0xf4f2ec), band: band(tiles({ size: [50, 200], bond: 'stack', colour: ACCENT, grout: 0xe7ddcf }), 1200, 'none'), foot: 'white', ceiling: { look: 'panels' }, chair: 'mouldedChair',
    parts: { seat: ACCENT, frame: 0xd8b98a, top: 0xf4f2ec, base: 0x6f7276, front: ACCENT, shade: ACCENT, all: ACCENT, wood: of('oak'), pot: 0xf4f2ec, cloth: ACCENT } },
  { key: 'trattoria', name: 'Trattoria', accent: 0x5c7a5a,
    floor: floorTiles({ size: [200, 200], joint: 4, colour: 0xb5623f, grout: 0x7a5a48, shine: 'matt' }), wall: { ...FRESH.bricks(), colour: 0xb06a4c, grout: 0xc9bba6 }, band: null, foot: 'wood', ceiling: { look: 'slats' }, chair: 'woodenChair',
    parts: { seat: of('linen', 0xd8cbb0), frame: 0x5d3f2b, top: of('oak'), base: 0x3a2a20, front: ACCENT, shade: ACCENT, all: 0x5d3f2b, wood: of('walnut'), pot: 0xb5623f, cloth: ACCENT } },
  { key: 'modern', name: 'Modern', accent: 0x3a4a5a,
    floor: { sort: 'stuff', of: 'concrete' }, wall: { ...FRESH.slats(), of: 'oak' }, band: null, foot: 'black', ceiling: { look: 'open' }, chair: 'mouldedChair',
    parts: { seat: of('velvet', ACCENT), frame: 0x26262b, top: of('oak'), base: 0x26262b, front: 0x26262b, shade: 0x26262b, all: 0x26262b, wood: of('oak'), pot: 0x26262b, cloth: ACCENT } },
  { key: 'street', name: 'Street kitchen', accent: 0xd9a441,
    floor: { sort: 'stuff', of: 'concrete', colour: 0x8f8d89 }, wall: { ...FRESH.bricks(), colour: 0x5a5350, grout: 0x3a3634 }, band: null, foot: 'black', ceiling: { look: 'open' }, chair: 'metalChair',
    parts: { seat: of('leather', 0x3a2a20), frame: 0x26262b, top: of('walnut'), base: 0x26262b, front: 0x34363a, shade: ACCENT, all: ACCENT, wood: of('walnut'), pot: 0x6f7276, cloth: ACCENT } },
  { key: 'garden', name: 'Garden', accent: 0x4f7a55,
    floor: floorTiles({ size: [60], joint: 2, bond: 'hex', colour: 0xe9e8e2, grout: 0x8b8b86 }), wall: paint(0xf2efe6), band: band(tiles({ size: [100, 100], bond: 'stack', colour: ACCENT, grout: 0xdfe6da }), 1200, 'brass'), foot: 'white', ceiling: { look: 'slats' }, chair: 'woodenChair',
    parts: { seat: of('velvet', ACCENT), frame: 0xd8b98a, top: of('marble'), base: 0xc08a3e, front: ACCENT, shade: 0xc08a3e, all: 0xd8b98a, wood: of('oak'), pot: 0xb5623f, cloth: ACCENT } },
  { key: 'evening', name: 'Evening', accent: 0x1d5c4d,
    floor: { sort: 'tiles', size: [600, 100], joint: 1, bond: 'herringbone', of: 'walnut', colour: 0x5d3f2b, grout: 0x2a1d14, shine: 'satin' }, wall: paint(0x24312f), band: band({ ...FRESH.slats(), of: 'walnut' }, 1100, 'brass'), foot: 'brass', ceiling: { look: 'plaster', colour: 0x2a2b2e }, chair: 'paddedChair',
    parts: { seat: of('velvet', ACCENT), frame: 0xc08a3e, top: of('blackMarble'), base: 0xc08a3e, front: ACCENT, shade: 0xc08a3e, all: 0x3a2a20, wood: of('walnut'), pot: 0x26262b, cloth: ACCENT } },
]
export const styleOf = key => STYLES.find(s => s.key === key) || null

/** Its colours filled in: its own strong one, or the brand's (`brand`), which then changes with it. */
export function styleIn(style, brand) {
  const to = brand ? 'brand:primary' : style.accent
  const fill = v => (v === ACCENT ? to : Array.isArray(v) || !v || typeof v !== 'object' ? v : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'accent' ? x : fill(x)])))
  return fill(style)
}

// What stands where guests are, by its group in the list, and a few of other groups that guests see.
const DRESSED = new Set(['Counter, tills and kiosks', 'Tables', 'Seating', 'Lights and plants', 'Outdoor'])
const ALSO = new Set(['barCounter', 'backBar', 'wineRack', 'divider', 'slatScreen', 'bookShelf', 'menuBoard', 'wasteStation', 'heatLamps'])
const WORK = new Set(['Cooking', 'Keeping warm', 'Preparing', 'Fridges and stores', 'Washing and cleaning'])
const groupOf = i => thingOf(i)?.group

/** A room to work in or to wash in: a style leaves it alone unless it is asked for by itself. */
export function isBack(plan, room) {
  if (room.floor === 'kitchen') return true
  const all = thingsIn(plan, room)
  const [work, guests] = [all.filter(i => WORK.has(groupOf(i))).length, all.filter(i => DRESSED.has(groupOf(i))).length]
  return all.some(i => groupOf(i) === 'Toilets') || work > guests
}
/** The rooms a style goes on when none is picked: a level's, less those at the back; all of them when there are no others. */
export function guestRooms(plan, level) {
  const here = onLevel(plan, level).rooms
  const out = here.filter(r => !isBack(plan, r))
  return out.length ? out : here
}

/** What a style makes of one part of a thing: a surface only where that part takes it, else the colour that has. */
function partIn(style, item, key, wood) {
  const seat = key.startsWith('chair-')
  const name = seat ? key.slice(6) : key
  const { parts } = style
  const v = name === 'all' && wood === 'wood' ? parts.wood : name === 'frame' && wood === 'wood' && typeof parts.frame !== 'object' ? parts.wood : name === 'front' && wood === 'wood' && item.kind === 'cabinet' ? parts.wood : parts[name]
  if (v == null || typeof v !== 'object') return v
  if (stuffsFor(name, wood, seat || thingOf(item)?.file).includes(v.of)) return v
  return v.colour ?? STUFFS[v.of].colour
}
function dressed(item, style) {
  if (isWallPiece(item)) { if (item.options.finish === 'glass') return item; const { band: _, foot: __, ...rest } = item.options; return { ...item, options: { ...rest, finish: style.wall, ...(style.band ? { band: style.band } : {}), ...(style.foot ? { foot: style.foot } : {}) } } }
  if (!(DRESSED.has(groupOf(item)) || ALSO.has(item.kind))) return item
  const chair = takesSeats(item) && item.options?.seats && chairsFor(item).some(c => c.value === style.chair) ? { chair: style.chair } : {}
  const now = { ...item, options: { ...item.options, ...chair } }
  const look = Object.fromEntries(Object.entries(partsOf(now)).map(([k, [, wood]]) => [k, partIn(style, now, k, wood)]).filter(([, v]) => v != null))
  if (!Object.keys(look).length) return item
  // The seats it had may have had other parts.
  return { ...now, options: { ...now.options, look } }
}

/** A plan with some of its rooms (ids) in a style (its key). Glass walls stay glass. */
export function dress(plan, key, rooms, { brand = false } = {}) {
  const style = styleOf(key) && styleIn(styleOf(key), brand)
  if (!style) return plan
  let next = plan
  const ids = new Set()
  for (const id of rooms) {
    const room = plan.rooms.find(r => r.id === id)
    if (!room) continue
    next = changeRoom(next, id, { floor: style.floor, ceiling: style.ceiling, ...(room.zones ? { zones: room.zones.map(z => ({ ...z, floor: style.zone || style.floor })) } : {}) })
    for (const w of wallsOf(plan, room)) if (w.finish !== 'glass') next = changeWall(next, w.id, { finish: style.wall, band: style.band || undefined, foot: style.foot })
    for (const i of thingsIn(plan, room)) ids.add(i.id)
  }
  return { ...next, items: next.items.map(i => (ids.has(i.id) ? dressed(i, style) : i)) }
}
