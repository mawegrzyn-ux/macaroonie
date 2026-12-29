// What Pepper read in a photo of a wall or a floor as a finish of the store
// designer (docs/RESTAURANT_SCENE.md 20). Pepper says what sort of thing it is, how
// many of them lie in the marked piece and which of the piece's own colours is
// which; the sizes come from what the person measured and the colours from the
// photo, never from the model. Pure.

import { BONDS, SHINES, SORTS, TILE_SIZES, isFinish } from './finishes.js'
import { LAID, STUFFS, WOODS } from './stuffs.js'

export const READ_SORTS = ['tiles', 'bricks', 'boards', 'slats', 'sheets', 'paint', 'stone', 'other']
export const READ_STONES = [...new Set([...LAID.wall, ...LAID.floor])]
export const FITS_WELL = ['good', 'near', 'poor'] // how alike the finish is

const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null }
const within = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)))
const one = (v, all, other) => (all.some(o => (o.value ?? o) === v) ? v : other)

/** A size somebody measured in a photo, as the one tiles are sold in when it is that near. */
function sold(size, on) {
  const all = [...TILE_SIZES.wall, ...TILE_SIZES.floor]
  const near = [...(TILE_SIZES[on] || []), ...all].flatMap(([a, b]) => [[a, b], [b, a]])
    .map(s => ({ s, off: Math.max(...s.map((v, i) => Math.abs(size[i] - v) / v)) })).sort((x, y) => x.off - y.off)[0]
  return near.off <= 0.07 ? near.s : size
}

/**
 * `read`: the model's answer. `piece`: { wide, tall (millimetres of what was marked), colours: ['#rrggbb'] }.
 * Gives a finish that can be painted, or null when none of ours is like it.
 */
export function finishFrom(read, { wide, tall, colours = [], on = 'wall' }) {
  const colour = (letter, other) => { const c = colours[String(letter || '').trim().toUpperCase().charCodeAt(0) - 65]; return /^#[0-9a-f]{6}$/i.test(c || '') ? parseInt(c.slice(1), 16) : other }
  const main = colour(read.colour, colour('A', 0xe4dccb))
  const joint = num(read.joint_mm) ?? 0
  const [along, up] = [num(read.along), num(read.up)]
  const side = (whole, n, guess) => (n ? whole / n : num(guess) ?? whole)
  const wood = one(read.wood, WOODS, undefined)
  const f = (() => {
    if (read.sort === 'tiles' || read.sort === 'bricks') {
      const gap = within(joint, 0, 30)
      const bond = read.sort === 'bricks' ? 'brick' : one(read.pattern, BONDS, 'stack')
      const w = side(wide, along, read.one_wide_mm) - gap
      const h = side(tall, up, read.one_high_mm) - gap
      const grout = colour(read.joint_colour, 0xb9b2a4)
      if (read.sort === 'bricks') return { sort: 'bricks', size: [within(w, 20, 1000), within(h, 20, 1000)], joint: gap, colour: main, grout }
      const shine = one(read.shine, SHINES, 'satin')
      if (bond === 'hex') return { sort: 'tiles', size: [within(w, 20, 600)], joint: gap, bond, colour: main, grout, shine }
      // Laid at right angles to each other, they can't be counted along and up.
      const size = bond === 'herringbone' ? [num(read.one_wide_mm), num(read.one_high_mm)].map(v => v ?? 100).sort((a, b) => b - a) : [w, h]
      const fits = sold(size.map(v => within(v, 20, 3000)), on)
      if (bond === 'herringbone' && fits[0] < fits[1] * 2) return { sort: 'tiles', size: fits, joint: gap, bond: 'brick', colour: main, grout, shine }
      return { sort: 'tiles', size: fits, joint: gap, bond, colour: main, grout, shine, ...(bond === 'check' ? { second: colour(read.second_colour, 0x26262a) } : {}), ...(bond === 'herringbone' && wood ? { of: wood } : {}) }
    }
    if (read.sort === 'boards' || read.sort === 'slats') {
      const painted = !!read.painted
      const all = along ? wide / along : up ? tall / up : num(read.one_wide_mm) ?? 100
      const of = painted ? {} : wood ? { of: wood } : {}
      if (read.sort === 'boards') return { sort: 'boards', wide: within(all, 30, 600), colour: main, ...(painted ? { painted: true } : of) }
      const gap = within(joint || all * 0.3, 3, 200)
      return { sort: 'slats', wide: within(all - gap, 10, 200), gap, colour: main, back: colour(read.second_colour, 0x1c1b1c), ...of }
    }
    if (read.sort === 'sheets') return { sort: 'sheets', wide: within(side(wide, along, read.one_wide_mm), 200, 3000), strip: 30, stuff: read.steel ? 'steel' : 'plastic', colour: main }
    if (read.sort === 'paint') return { sort: 'paint', colour: main }
    if (read.sort === 'stone' && LAID[on].includes(read.stone)) return { sort: 'stuff', of: read.stone, ...(STUFFS[read.stone].dye ? { colour: main } : {}) }
    return null
  })()
  return f && SORTS[f.sort].on.includes(on) && isFinish(f) ? f : null
}
