// Paints a finish made of numbers (shared/scene/finishes.js) into canvases: its
// colour, how high it stands and how dull it is. One repeat of it, whole tiles
// (repeatOf()), so any size and any colour is drawn at its true size with no
// picture file. Boards and slats are painted lying down; who lays them turns them.
// No three.js here: the store designer's swatches use it as well.

import { repeatOf } from '@shared/scene/finishes.js'
import { STUFFS } from '@shared/scene/stuffs.js'
import { blotches, brushed, dice, grey, paint, planks, rgb, specks } from './paint.js'

const SHARP = 1024
const parts = c => [c >> 16 & 255, c >> 8 & 255, c & 255]
const css = c => rgb(parts(c), 0)
export const SHINE = { gloss: 0.16, satin: 0.42, matt: 0.8 }

/** The tiles of one repeat: [{ pts or [x, y, w, h], n }] in millimetres, those over an edge drawn on its other side too. */
function tilesOf(l, r) {
  const [w, h] = [l.size[0], l.size[1] ?? l.size[0]]
  const j = l.joint
  const out = []
  const put = (x, y, tw, th, n) => { for (const dx of x < 0 ? [0, r.wide] : x + tw > r.wide + 0.01 ? [0, -r.wide] : [0]) for (const dy of y < 0 ? [0, r.tall] : y + th > r.tall + 0.01 ? [0, -r.tall] : [0]) out.push({ box: [x + dx, y + dy, tw, th], n }) }
  if (l.bond === 'hex') {
    const [px, py] = [w + j, (w + j) * Math.sqrt(3) / 2]
    const R = w / Math.sqrt(3)
    for (let y = 0; y <= r.rows; y += 1) for (let x = 0; x <= r.cols; x += 1) {
      const mid = [(x + (y % 2 ? 0.5 : 0)) * px, y * py]
      // The same tile at both ends of the repeat is one tile.
      out.push({ mid, R, n: (y % r.rows) * r.cols + x % r.cols })
    }
    return out
  }
  if (l.bond === 'herringbone') {
    const cell = Math.min(...l.size) + j
    const long = r.k * cell - j
    for (let y = 0; y < r.rows; y += 1) for (let x = 0; x < r.cols; x += 1) {
      const d = ((x - y) % (2 * r.k) + 2 * r.k) % (2 * r.k)
      if (d === 0) put(x * cell + j / 2, y * cell + j / 2, long, cell - j, y * r.cols + x)
      else if (d === 2 * r.k - 1) put(x * cell + j / 2, y * cell + j / 2, cell - j, long, y * r.cols + x)
    }
    return out
  }
  const over = { brick: 1 / 2, third: 1 / 3 }[l.sort === 'bricks' ? 'brick' : l.bond] || 0
  for (let y = 0; y < r.rows; y += 1) for (let x = 0; x < r.cols; x += 1) {
    const at = (x + (y * over) % 1) * (w + j) + j / 2
    put(at, y * (h + j) + j / 2, w, h, y * r.cols + x)
    if (out.at(-1).n === y * r.cols + x && l.bond === 'check' && (x + y) % 2) for (const o of out) if (o.n === y * r.cols + x) o.second = true
  }
  return out
}

function tiled(l, side, picture) {
  const r = repeatOf(l)
  const brick = l.sort === 'bricks'
  const wood = l.bond === 'herringbone'
  const all = tilesOf(l, r)
  const dull = brick ? 0.88 : SHINE[l.shine]
  const luck = dice(41)
  const own = Array.from({ length: r.cols * r.rows }, () => luck(-1, 1))
  const draw = what => (g, W, H) => {
    const [kx, ky] = [W / r.wide, H / r.tall]
    const R = dice(17)
    if (what === 'colour') g.fillStyle = css(l.grout)
    else grey(g, what === 'bump' ? 0 : 235)
    g.fillRect(0, 0, W, H)
    // A joint is never thinner than a point, or it would come and go.
    const thin = Math.max(0, 1.1 - l.joint * kx) / 2
    const fill = (o, inset) => {
      g.beginPath()
      if (o.mid) for (let i = 0; i < 6; i += 1) { const a = (i + 0.5) * Math.PI / 3; g.lineTo(o.mid[0] * kx + Math.cos(a) * (o.R * kx - inset), o.mid[1] * ky + Math.sin(a) * (o.R * ky - inset)) }
      else { const [x, y, w, h] = o.box; g.roundRect(x * kx + inset, y * ky + inset, Math.max(0.5, w * kx - 2 * inset), Math.max(0.5, h * ky - 2 * inset), brick ? 2 : 1) }
      g.fill()
    }
    for (const o of all) {
      const v = own[o.n % own.length]
      if (what === 'colour') { g.fillStyle = rgb(parts(o.second ? l.second : l.colour), v * (brick ? 20 : wood ? 14 : 5)); fill(o, thin) }
      else if (what === 'bump') {
        // The edges roll over into the joint.
        const deep = Math.min(4, 5 * kx)
        for (const [by, up] of [[0, 90], [0.3, 150], [0.6, 192], [1, 214]]) { grey(g, up + v * (brick ? 16 : 6)); fill(o, thin + by * deep) }
      } else { grey(g, (dull + v * 0.05) * 255); fill(o, thin) }
    }
    if (wood && what === 'colour') { if (picture) veneer(g, all, own, kx, ky, R, picture, l); else grain(g, all, kx, ky, R) }
    if (what === 'colour') { blotches(g, R, W, H, 16, brick ? 0.08 : 0.025); specks(g, R, W, H, W * 3, brick ? 0.09 : 0.025) }
    if (brick && what !== 'rough') for (let i = 0; i < W * 0.9; i += 1) { g.fillStyle = `rgba(0,0,0,${R(0.05, what === 'bump' ? 0.45 : 0.2)})`; g.fillRect(R(0, W), R(0, H), R(1, 4) * W / 1024, R(1, 2.4) * W / 1024) }
    if (what === 'rough') { blotches(g, R, W, H, 12, 0.1, '255,255,255'); blotches(g, R, W, H, 8, 0.08, '0,0,0') }
  }
  // As sharp along as up: a repeat isn't square.
  const [W, H] = r.wide >= r.tall ? [side, Math.max(64, Math.round(side * r.tall / r.wide))] : [Math.max(64, Math.round(side * r.wide / r.tall)), side]
  return { r, colour: () => paint(W, H, draw('colour')), bump: () => paint(W / 2 | 0, H / 2 | 0, draw('bump')), rough: () => paint(W / 2 | 0, H / 2 | 0, draw('rough')) }
}

/** The grain of each board of a herringbone floor, along it. */
function grain(g, all, kx, ky, R) {
  for (const { box: [x, y, w, h] } of all) {
    g.save()
    g.beginPath()
    g.rect(x * kx, y * ky, w * kx, h * ky)
    g.clip()
    for (let k = 0; k < 9; k += 1) {
      g.strokeStyle = `rgba(${R(0, 1) > 0.4 ? '38,20,8' : '255,218,168'},${R(0.05, 0.2)})`
      g.lineWidth = R(0.5, 1.5)
      const t = R(0, 1)
      g.beginPath()
      if (w > h) { g.moveTo(x * kx, (y + h * t) * ky); g.lineTo((x + w) * kx, (y + h * (t + R(-0.1, 0.1))) * ky) } else { g.moveTo((x + w * t) * kx, y * ky); g.lineTo((x + w * (t + R(-0.1, 0.1))) * kx, (y + h) * ky) }
      g.stroke()
    }
    g.restore()
  }
}

/** Each board of a herringbone floor cut from a picture of the wood, along it. */
function veneer(g, all, own, kx, ky, R, picture, l) {
  const [across, up] = STUFFS[l.of].across
  const cuts = own.map(() => [R(0, 1), R(0, 1)])
  for (const { box: [x, y, w, h], n } of all) {
    const [long, thin] = [Math.max(w, h), Math.min(w, h)]
    const [sw, sh] = [Math.min(1, long / across) * picture.naturalWidth, Math.min(1, thin / up) * picture.naturalHeight]
    const [a, b] = cuts[n % cuts.length]
    g.save()
    g.translate(x * kx, y * ky)
    if (h > w) { g.translate(w * kx, 0); g.rotate(Math.PI / 2) }
    const [dw, dh] = h > w ? [h * ky, w * kx] : [w * kx, h * ky]
    g.drawImage(picture, a * (picture.naturalWidth - sw), b * (picture.naturalHeight - sh), sw, sh, 0.5, 0.5, dw - 1, dh - 1)
    const v = own[n % own.length]
    g.fillStyle = v > 0 ? `rgba(255,236,205,${v * 0.13})` : `rgba(30,14,4,${-v * 0.2})`
    g.fillRect(0.5, 0.5, dw - 1, dh - 1)
    g.restore()
  }
}

/** Boards lying down, each cut from another spot of a picture of the wood: { colour, bump } of one repeat. */
function boardsOf(l, r, picture, slats) {
  const [W, H] = [1536, Math.max(128, Math.round(1536 * r.tall / r.wide))]
  const [across, up] = STUFFS[l.of].across
  const one = H / r.n
  const high = one * l.wide / (l.wide + (l.gap || 0))
  const R = dice(83)
  const rows = Array.from({ length: r.n }, () => ({ ends: slats ? [R(0, 1)] : [R(0, 0.45), R(0.5, 0.95)], cuts: [0, 1, 2].map(() => [R(0, 1), R(0, 1), R(-1, 1)]) }))
  const draw = what => paint(W, H, g => {
    g.fillStyle = what ? '#000' : '#1d130b'
    g.fillRect(0, 0, W, H)
    rows.forEach(({ ends, cuts }, i) => {
      const y = i * one
      // From one end to the next, the last over the repeat's edge.
      ends.forEach((from, k) => {
        const to = ends[k + 1] ?? ends[0] + 1
        const w = (to - from) * W
        for (const x of [from * W, from * W - W]) {
          if (x + w < 0 || x > W) continue
          const [a, b, v] = cuts[k]
          const gap = slats ? 0 : 1
          if (what) { grey(g, 205 + v * 14); g.fillRect(x + gap, y + gap, w - gap * 2, high - gap * 2); continue }
          const sw = Math.min(1, (to - from) * r.wide / across) * picture.naturalWidth
          const sh = Math.min(1, l.wide / up) * picture.naturalHeight
          g.drawImage(picture, a * (picture.naturalWidth - sw), b * (picture.naturalHeight - sh), sw, sh, x + gap, y + gap, w - gap * 2, high - gap * 2)
          g.fillStyle = v > 0 ? `rgba(255,236,205,${v * 0.12})` : `rgba(30,14,4,${-v * 0.2})`
          g.fillRect(x + gap, y + gap, w - gap * 2, high - gap * 2)
        }
      })
    })
  })
  return draw
}

function wooden(l, picture) {
  const r = repeatOf(l)
  const soft = l.painted ? 0.25 : 1
  const slats = l.sort === 'slats'
  const cut = picture && boardsOf(l, r, picture, slats)
  const put = bump => {
    const c = cut ? cut(bump) : planks(61, parts(l.colour), r.n, bump, soft)
    if (!slats) return c
    // What is behind shows between them, darker by the slat it lies beside.
    const g = c.getContext('2d')
    const [one, gap] = [c.height / r.n, c.height / r.n * l.gap / (l.wide + l.gap)]
    for (let i = 0; i < r.n; i += 1) {
      const y = (i + 1) * one - gap
      if (bump) grey(g, 0); else g.fillStyle = css(l.back)
      g.fillRect(0, y, c.width, gap)
      if (bump) continue
      g.fillStyle = 'rgba(0,0,0,.4)'
      g.fillRect(0, y, c.width, gap * 0.4)
      g.fillStyle = 'rgba(255,240,215,.14)'
      g.fillRect(0, i * one, c.width, Math.max(1, one * 0.05))
    }
    return c
  }
  return { r, colour: () => put(false), bump: () => put(true), dull: l.painted ? 0.5 : 0.46, lies: true }
}

function sheet(l, side) {
  const r = repeatOf(l)
  const steel = l.stuff === 'steel'
  const strip = l.strip / l.wide
  const edge = (g, W, H, how) => { g.fillStyle = how; g.fillRect(0, 0, W * strip / 2, H); g.fillRect(W * (1 - strip / 2), 0, W * strip / 2, H) }
  return {
    r, metal: steel ? 0.82 : 0, dull: steel ? null : 0.3,
    colour: () => paint(side, side, (g, W, H) => {
      const R = dice(23)
      if (steel) g.drawImage(brushed(false), 0, 0, W, H); else { g.fillStyle = '#fafafa'; g.fillRect(0, 0, W, H) }
      // The tint is laid over the brushing.
      g.globalCompositeOperation = 'multiply'
      g.fillStyle = css(l.colour)
      g.fillRect(0, 0, W, H)
      g.globalCompositeOperation = 'source-over'
      blotches(g, R, W, H, 8, 0.03)
      edge(g, W, H, steel ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.05)')
      g.fillStyle = 'rgba(0,0,0,.34)'
      for (const x of [strip / 2, 1 - strip / 2]) g.fillRect(W * x - 1, 0, 2, H)
    }),
    bump: () => paint(side / 2, side / 2, (g, W, H) => { grey(g, 120); g.fillRect(0, 0, W, H); edge(g, W, H, '#d8d8d8') }),
    ...(steel ? { rough: () => brushed(true) } : {}),
  }
}

const painted = l => ({
  r: repeatOf(l), dull: 0.82,
  colour: () => paint(512, 512, (g, w, h) => { const R = dice(25); g.fillStyle = css(l.colour); g.fillRect(0, 0, w, h); blotches(g, R, w, h, 26, 0.022); blotches(g, R, w, h, 20, 0.03, '255,255,255'); specks(g, R, w, h, 3000, 0.022) }),
})

/**
 * { r (repeatOf()), colour(), bump(), rough(): each makes a canvas; dull: how rough it
 * is with no picture of that; metal; lies: painted lying down }. Its colours are numbers already (lookIn()). `picture`: of the wood it is `of`, once that is here.
 */
export function paintLook(l, side = SHARP, picture = null) {
  if (l.sort === 'tiles' || l.sort === 'bricks') return tiled(l, side, picture)
  if (l.sort === 'boards' || l.sort === 'slats') return wooden(l, picture)
  return l.sort === 'sheets' ? sheet(l, side) : painted(l)
}
