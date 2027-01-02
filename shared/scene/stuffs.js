// What floors, walls and things can be made of that comes from a picture
// (docs/RESTAURANT_SCENE.md 17): each a surface of the office's scene/things/surfaces.
// A plan names one, never a file: a floor or wall as { sort: 'stuff', of: 'terrazzo' },
// wood as { sort: 'boards', of: 'oak' }, a part of a thing as { of: 'leather', colour }
// in its options.look. And a group's own pictures, by their address in Media, or
// 'brand:logo'. Pure.

/** Each: name; across: millimetres one repeat covers, along and up; colour: what it looks like from far; dye: takes any colour, `colour` until one is picked. */
import { isWallPiece } from './piece.js'

export const STUFFS = {
  oak: { name: 'Oak', across: [1830, 1830], colour: 0xb58a55 },
  walnut: { name: 'Walnut', across: [1000, 1000], colour: 0x74543f },
  marble: { name: 'White marble', across: [1500, 1500], colour: 0xd9dadd },
  blackMarble: { name: 'Black marble', across: [1500, 1500], colour: 0x23211f },
  terrazzo: { name: 'Terrazzo', across: [1000, 1000], colour: 0xd8d1c8 },
  fineTerrazzo: { name: 'Fine terrazzo', across: [1000, 1000], colour: 0xb9b3ac },
  concrete: { name: 'Concrete', across: [2400, 1200], colour: 0xb4b3b0, dye: true },
  carpet: { name: 'Carpet', across: [1000, 1000], colour: 0x3c4a63, dye: true },
  leather: { name: 'Leather', across: [300, 300], colour: 0x7a4a2f, dye: true },
  quilted: { name: 'Quilted leather', across: [950, 950], colour: 0x9a3b32, dye: true },
  linen: { name: 'Linen', across: [270, 270], colour: 0xb9ab93, dye: true },
  velvet: { name: 'Velvet', across: [284, 284], colour: 0x2f5a4c, dye: true },
}
export const WOODS = ['oak', 'walnut']
const TOPS = [...WOODS, 'marble', 'blackMarble', 'terrazzo', 'fineTerrazzo', 'concrete']
const SEATS = ['leather', 'quilted', 'linen', 'velvet']
/** What a floor or a wall may be all of. Wood is laid as boards. */
export const LAID = { floor: ['terrazzo', 'fineTerrazzo', 'concrete', 'marble', 'blackMarble', 'carpet'], wall: ['concrete', 'marble', 'blackMarble', 'terrazzo', 'linen', 'quilted'] }

export const isStuff = v => typeof v === 'string' && Object.hasOwn(STUFFS, v)
export const isWood = v => WOODS.includes(v)
/** What a part of a thing may be made of, by its name and whether woods suit it. A thing from a file has its own picture: colours alone. */
export function stuffsFor(part, wood, file) {
  if (file) return []
  if (part === 'top') return TOPS
  if (part === 'seat') return SEATS
  if (part === 'cloth') return ['linen']
  return wood === 'wood' ? WOODS : []
}

// ── A group's own pictures ───────────────────────────────────────

export const MAX_PICTURES = 24 // different ones a plan may have
export const LOGO = 'brand:logo'
/** An address a plan may keep: a file of Media, or the logo, whatever it is then. That it is the group's own is the route's to check. */
export const isPicture = v => v === LOGO || (typeof v === 'string' && v.length <= 500 && /^(\/uploads\/|https:\/\/)[\w\-./~%:@+()!,=&?]+$/.test(v) && !v.includes('..'))
/** Every picture on a plan, each once. */
export function picturesOn(plan) {
  const of = f => (f && typeof f === 'object' && f.sort === 'picture' ? [f.image] : [])
  return [...new Set([...plan.items.flatMap(i => [...(i.options?.image ? [i.options.image] : []), ...of(i.options?.floor), ...(isWallPiece(i) ? [...of(i.options?.finish), ...of(i.options?.band?.finish)] : [])]), ...plan.rooms.flatMap(r => [...of(r.floor), ...(r.zones || []).flatMap(z => of(z.floor))]), ...plan.walls.flatMap(w => [...of(w.finish), ...of(w.band?.finish)])])]
}
