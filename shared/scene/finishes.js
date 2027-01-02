// What the floors and walls of a floor plan are made of (docs/RESTAURANT_SCENE.md
// 14). A finish is a ready made name ('cream', 'stone': READY below), or numbers:
//
//   { sort: 'tiles', size: [150, 75], joint: 2, bond: 'brick', colour, grout, shine: 'gloss' }
//      bond: 'brick' (half over), 'third', 'stack', 'check' (with `second`), 'herringbone', 'hex' (size: [across])
//   { sort: 'bricks', size, joint, colour, grout }
//   { sort: 'boards', wide: 180, colour, painted }        grain along the floor, or up the wall
//   { sort: 'slats', wide: 27, gap: 13, colour, back }
//   { sort: 'sheets', wide: 1220, strip: 30, stuff: 'steel' or 'plastic', colour }
//   { sort: 'paint', colour }
//   { sort: 'stuff', of: 'terrazzo', colour }             from a picture (stuffs.js); colour only where it is dyed
//   { sort: 'picture', image, wide, shine, relief }       the group's own; relief: what is light in it stands out a little
//
// Boards, slats and a herringbone may be `of` a wood of stuffs.js: then they have no colour.
//
// with `turn`, the degrees a floor's is laid at. Sizes are millimetres. A colour is
// a number, or 'brand:primary' and the like: the group's own, whatever it is then
// (lookIn()). A wall may have a band of something else: { from, up, finish, trim },
// heights from its level's floor, and `foot`, what runs along its foot.
//
// Pure: three/looks.js paints them, checkPlan() refuses what can't be painted.

import { isWallPiece } from './piece.js'
import { LAID, STUFFS, WOODS, isPicture, isStuff, isWood } from './stuffs.js'

export const MAX_LOOKS = 16 // different ones made of numbers a plan may have: each is pictures on the graphics card
export const BRAND_KEYS = ['primary', 'accent', 'background', 'surface', 'text', 'muted', 'border']
const NO_BRAND = { primary: '#630812', accent: '#f4a7b9', background: '#ffffff', surface: '#f9f6f1', text: '#1a1a1a', muted: '#666666', border: '#e5e7eb' }

export const SORTS = {
  tiles: { name: 'Tiles', on: ['floor', 'wall'] },
  paint: { name: 'Paint', on: ['wall'] },
  bricks: { name: 'Brick', on: ['wall'] },
  boards: { name: 'Wood boards', on: ['floor', 'wall'] },
  slats: { name: 'Slatted wood', on: ['wall'] },
  sheets: { name: 'Wall sheets', on: ['wall'] },
  stuff: { name: 'Real materials', on: ['floor', 'wall'] },
  picture: { name: 'Picture', on: ['floor', 'wall'] },
}
export const BONDS = [['brick', 'Like brick'], ['third', 'A third over'], ['stack', 'In line'], ['check', 'Checkerboard'], ['herringbone', 'Herringbone'], ['hex', 'Hexagons']].map(([value, label]) => ({ value, label }))
export const SHINES = [['gloss', 'Shiny'], ['satin', 'Satin'], ['matt', 'Matt']].map(([value, label]) => ({ value, label }))
/** The sizes tiles are sold in, in millimetres, by where they go. */
export const TILE_SIZES = {
  wall: [[150, 75], [200, 100], [100, 100], [150, 150], [200, 200], [300, 600], [50, 200], [75, 300]],
  floor: [[150, 150], [200, 200], [300, 300], [600, 300], [600, 600], [1200, 600], [1200, 200], [900, 150]],
}
/** What runs along a wall's foot or the edge of its band: [colour, metal]. */
export const TRIMS = { wood: { name: 'Wood', colour: null }, white: { name: 'White', colour: 0xe9e6df }, black: { name: 'Black', colour: 0x26262b }, steel: { name: 'Steel', colour: 0xb4babf, metal: true }, brass: { name: 'Brass', colour: 0xc08a3e, metal: true }, none: { name: 'Nothing', colour: null } }

const OAK = 0xb98a56
/** What each sort starts as. */
export const FRESH = {
  tiles: on => (on === 'floor' ? { sort: 'tiles', size: [300, 300], joint: 3, bond: 'stack', colour: 0xb9b4aa, grout: 0x6f6a62, shine: 'satin' } : { sort: 'tiles', size: [150, 75], joint: 2, bond: 'brick', colour: 0xf1ede2, grout: 0xb9b2a4, shine: 'gloss' }),
  paint: () => ({ sort: 'paint', colour: 0xe4dccb }),
  bricks: () => ({ sort: 'bricks', size: [215, 65], joint: 10, colour: 0x9a4f38, grout: 0xb8ab98 }),
  boards: on => (on === 'floor' ? { sort: 'boards', wide: 180, colour: OAK } : { sort: 'boards', wide: 95, colour: 0xdedbd0, painted: true }),
  slats: () => ({ sort: 'slats', wide: 27, gap: 13, colour: OAK, back: 0x1c1b1c }),
  sheets: () => ({ sort: 'sheets', wide: 1220, strip: 30, stuff: 'steel', colour: 0xe2e6e9 }),
  stuff: on => ({ sort: 'stuff', of: LAID[on][0] }),
  picture: () => ({ sort: 'picture', image: null, wide: 1000 }),
}

const t = (name, on, look) => ({ name, on, look })
/** Ideas to start from: each is as good as what is typed. */
export const IDEAS = [
  t('White metro', 'wall', FRESH.tiles('wall')),
  t('Brand metro', 'wall', { ...FRESH.tiles('wall'), colour: 'brand:primary', grout: 0xd8d2c4 }),
  t('Tall stacked', 'wall', { ...FRESH.tiles('wall'), size: [50, 200], bond: 'stack', colour: 0xc7623a, grout: 0xe7ddcf }),
  t('White squares', 'wall', { ...FRESH.tiles('wall'), size: [100, 100], bond: 'stack', colour: 0xf4f2ec, grout: 0x55565a }),
  t('Slatted oak', 'wall', { ...FRESH.slats(), of: 'oak' }),
  t('White boards', 'wall', FRESH.boards('wall')),
  t('Old brick', 'wall', FRESH.bricks()),
  t('White brick', 'wall', { ...FRESH.bricks(), colour: 0xe6e2d8, grout: 0xd8d3c7 }),
  t('Steel sheets', 'wall', FRESH.sheets()),
  t('White sheets', 'wall', { ...FRESH.sheets(), stuff: 'plastic', colour: 0xf2f3f1 }),
  t('Warm white', 'wall', { sort: 'paint', colour: 0xf0ebe0 }),
  t('Brand paint', 'wall', { sort: 'paint', colour: 'brand:primary' }),
  t('Concrete', 'wall', { sort: 'stuff', of: 'concrete' }),
  t('White marble', 'wall', { sort: 'stuff', of: 'marble' }),
  t('Walnut slats', 'wall', { ...FRESH.slats(), of: 'walnut' }),
  t('Terrazzo', 'floor', { sort: 'stuff', of: 'terrazzo' }),
  t('Polished concrete', 'floor', { sort: 'stuff', of: 'concrete' }),
  t('Brand carpet', 'floor', { sort: 'stuff', of: 'carpet', colour: 'brand:primary' }),
  t('Checkerboard', 'floor', { sort: 'tiles', size: [300, 300], joint: 2, bond: 'check', colour: 0xf0ede5, second: 0x26262a, grout: 0x8d8a84, shine: 'gloss' }),
  t('White hexagons', 'floor', { sort: 'tiles', size: [60], joint: 2, bond: 'hex', colour: 0xe9e8e2, grout: 0x8b8b86, shine: 'satin' }),
  t('Big grey tiles', 'floor', { sort: 'tiles', size: [600, 600], joint: 3, bond: 'stack', colour: 0xa9a7a2, grout: 0x77746e, shine: 'matt' }),
  t('Quarry tiles', 'floor', { sort: 'tiles', size: [150, 150], joint: 6, bond: 'stack', colour: 0x9a4a35, grout: 0x4f463f, shine: 'matt' }),
  t('Oak boards', 'floor', { ...FRESH.boards('floor'), of: 'oak' }),
  t('Walnut boards', 'floor', { sort: 'boards', wide: 140, colour: 0x5d3f2b, of: 'walnut' }),
  t('Oak herringbone', 'floor', { sort: 'tiles', size: [600, 100], joint: 1, bond: 'herringbone', of: 'oak', colour: OAK, grout: 0x4a3322, shine: 'satin' }),
]

// ── Checked ──────────────────────────────────────────────────────

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const one = (v, all) => all.some(o => (o.value ?? o) === v)
export const isColour = v => (Number.isInteger(v) && v >= 0 && v <= 0xffffff) || (typeof v === 'string' && v.startsWith('brand:') && BRAND_KEYS.includes(v.slice(6)))
const optional = (v, fits) => v === undefined || fits(v)
const FITS = {
  tiles: l => Array.isArray(l.size) && (l.bond === 'hex' ? l.size.length === 1 : l.size.length === 2) && l.size.every(v => num(v, 20, 3000)) && num(l.joint, 0, 30) && one(l.bond, BONDS)
    && (l.bond !== 'check' || isColour(l.second)) && isColour(l.grout) && one(l.shine, SHINES),
  bricks: l => Array.isArray(l.size) && l.size.length === 2 && l.size.every(v => num(v, 20, 1000)) && num(l.joint, 0, 30) && isColour(l.grout),
  boards: l => num(l.wide, 30, 600) && optional(l.painted, v => typeof v === 'boolean'),
  slats: l => num(l.wide, 10, 200) && num(l.gap, 3, 200) && isColour(l.back),
  sheets: l => num(l.wide, 200, 3000) && num(l.strip, 0, 100) && one(l.stuff, ['steel', 'plastic']),
  paint: () => true,
  stuff: l => isStuff(l.of) && !WOODS.includes(l.of) && (l.colour === undefined || !!STUFFS[l.of].dye),
  picture: l => (l.image === null || isPicture(l.image)) && num(l.wide, 20, 20000) && optional(l.shine, v => one(v, SHINES)) && optional(l.relief, v => typeof v === 'boolean'),
}
// What needs no colour, and what may be of a wood.
const OWN = new Set(['stuff', 'picture'])
const WOODEN = new Set(['boards', 'slats', 'tiles'])
/** What a part of a thing is made of: a colour, or something of stuffs.js with one where it is dyed. */
export const isPart = v => isColour(v) || (!!v && typeof v === 'object' && !Array.isArray(v) && isStuff(v.of) && (v.colour === undefined || (!!STUFFS[v.of].dye && isColour(v.colour))) && Object.keys(v).every(k => k === 'of' || k === 'colour'))
// What the ceiling of a room is, seen from inside.
export const CEILINGS = { plaster: 'Plaster', panels: 'Square panels', slats: 'Wood slats', open: 'Open, with ducts' }
export const isCeiling = c => c == null || (typeof c === 'object' && Object.hasOwn(CEILINGS, c.look) && optional(c.colour, isColour))
/** A finish that can be painted: a name, or numbers that make sense. */
export const isFinish = f => f == null || (typeof f === 'string' ? f.length <= 40 : typeof f === 'object' && !Array.isArray(f) && Object.hasOwn(FITS, f.sort) && (f.colour === undefined ? OWN.has(f.sort) : isColour(f.colour)) && (f.of === undefined || f.sort === 'stuff' || (WOODEN.has(f.sort) && isWood(f.of))) && FITS[f.sort](f) && optional(f.turn, v => num(v, 0, 360)))
/** A wall's band and foot. */
export const isDressed = w => (w.band == null || (typeof w.band === 'object' && num(w.band.from, 0, 20000) && num(w.band.up, 0, 20000) && w.band.up > w.band.from && w.band.finish != null && w.band.finish !== 'glass' && isFinish(w.band.finish) && optional(w.band.trim, v => Object.hasOwn(TRIMS, v))))
  && optional(w.foot, v => Object.hasOwn(TRIMS, v))

/** How many different finishes made of numbers a plan has. */
export function looksOn(plan) {
  const all = [...plan.rooms.flatMap(r => [r.floor, ...(r.zones || []).map(z => z.floor)]), ...plan.walls.flatMap(w => [w.finish, w.band?.finish]), ...plan.items.flatMap(i => [i.options?.floor, ...(isWallPiece(i) ? [i.options?.finish, i.options?.band?.finish] : [])])]
  return new Set(all.filter(f => f && typeof f === 'object').map(f => JSON.stringify(f))).size
}

// ── In colours, and how it lies ──────────────────────────────────

/** A colour as a number: the group's own where it names one (`brand`: brandColours()'s, '#rrggbb' by key). */
export function colourIn(v, brand) {
  if (typeof v === 'number') return v
  const key = String(v ?? '').slice(6)
  return Number.parseInt(String(brand?.[key] || NO_BRAND[key] || '#999999').slice(1), 16)
}
/** A finish with every colour a number. A name stays as it is. */
export const lookIn = (f, brand) => (f && typeof f === 'object' ? Object.fromEntries(Object.entries(f).map(([k, v]) => [k, ['colour', 'second', 'grout', 'back'].includes(k) ? colourIn(v, brand) : v])) : f)

const PIECE = 1500 // about how much of a floor or wall one picture shows, in millimetres
const times = (one, of) => Math.max(of, Math.round(PIECE / one / of) * of)
/**
 * What one repeat of a finish covers: { wide, tall } in millimetres, always whole
 * tiles, so the joints meet where it begins again. For tiles { cols, rows } too;
 * for boards and slats, which are painted lying down, { n } of them up the picture.
 */
export function repeatOf(l) {
  if (l.sort === 'tiles' || l.sort === 'bricks') {
    const [w, h] = [l.size[0] + l.joint, (l.size[1] ?? l.size[0]) + l.joint]
    if (l.bond === 'hex') { const cols = Math.min(24, times(w, 1)); const up = w * Math.sqrt(3) / 2; const rows = Math.min(28, times(up, 2)); return { cols, rows, wide: cols * w, tall: rows * up } }
    // Laid at right angles to each other, a tile is as long as so many times its width.
    if (l.bond === 'herringbone') { const [long, thin] = [Math.max(...l.size), Math.min(...l.size)]; const k = Math.max(2, Math.min(10, Math.round((long + l.joint) / (thin + l.joint)))); const cell = thin + l.joint; const n = 2 * k * Math.max(1, Math.round(PIECE / (2 * k * cell))); return { k, cols: n, rows: n, wide: n * cell, tall: n * cell } }
    const [cols, rows] = [Math.min(30, times(w, l.bond === 'check' ? 2 : 1)), Math.min(48, times(h, { third: 3, stack: 1 }[l.bond] || 2))]
    return { cols, rows, wide: cols * w, tall: rows * h }
  }
  if (l.sort === 'boards' || l.sort === 'slats') { const one = l.wide + (l.gap || 0); const n = Math.max(4, Math.min(24, Math.round(1000 / one))); return { n, wide: 2400, tall: n * one } }
  if (l.sort === 'stuff') { const [wide, tall] = STUFFS[l.of].across; return { wide, tall } }
  if (l.sort === 'picture') return { wide: l.wide, tall: l.wide / (l.shape || 1) }
  if (l.sort === 'sheets') return { wide: l.wide, tall: l.wide }
  return { wide: 3000, tall: 3000 }
}

const inches = ([w, h]) => (h ? `${w / 10} x ${h / 10} cm` : `${w / 10} cm`)
export const sizeName = inches
/** A finish in words: 'Tiles, 15 x 7.5 cm'. `names`: the ready made ones' by key. */
export function finishName(f, names = {}) {
  if (!f || typeof f === 'string') return names[f] || 'As the plan has it'
  if (f.sort === 'tiles') return 'Tiles, ' + inches(f.size)
  if (f.sort === 'stuff') return STUFFS[f.of].name
  if (f.sort === 'picture') return f.image ? `Your picture, ${Math.round(f.wide / 10)} cm wide` : 'No picture yet'
  if (f.sort === 'boards') return `${f.of ? STUFFS[f.of].name : f.painted ? 'Painted' : 'Wood'} boards, ${f.wide / 10} cm`
  if (f.sort === 'sheets') return f.stuff === 'steel' ? 'Steel sheets' : 'Smooth wall sheets'
  return SORTS[f.sort].name
}

/**
 * A wall from its foot up, as [{ low, high, finish, from }] in millimetres: `from` is
 * where the finish starts, so that a row of tiles isn't cut there. Glass has no band.
 */
export function layersOf(wall, low, high) {
  const b = wall.finish === 'glass' ? null : wall.band
  if (!b || b.up <= low || b.from >= high) return [{ low, high, finish: wall.finish, from: 0 }]
  const [from, up] = [Math.max(low, b.from), Math.min(high, b.up)]
  return [
    ...(from > low ? [{ low, high: from, finish: wall.finish, from: 0 }] : []),
    { low: from, high: up, finish: b.finish, from: b.from, band: true },
    ...(up < high ? [{ low: up, high, finish: wall.finish, from: b.from > 0 ? 0 : b.up }] : []),
  ]
}
