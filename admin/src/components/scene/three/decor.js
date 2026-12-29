// Signs with words, what makes a room nice, safety and outdoors, in 3D (kinds.js,
// whose tools these draw with).

import * as THREE from 'three'
import { BLACK, C, DARK, GREY, METAL, STEEL, WHITE, glow, luck } from './palette.js'

const SOIL = ['matte', 0x2e2018]
const RED = ['gloss', 0xc4201a]
const LEAVES = [C.leaf, 0x568a45, 0x3a6634, 0x6f9c4f]
const middle = t => (t.z1 + t.z2) / 2
/** Its words as large as fit a board, middle at x, y. */
function write(t, of, w, h, x, y, z, how, turn) {
  const p = t.words(t.o.words, of, how)
  if (!p) return
  const wide = Math.min(w, h * p.shape)
  const m = t.plane(p.plain, wide, wide / p.shape, x, y, z)
  if (turn) m.rotation.set(...turn)
}
/** Leaves in a clump: `n` of them about a place, each `size` long. */
function leaves(t, n, [x, y, z], [w, h, d], size, seed = 1) {
  const blade = new THREE.Shape()
  blade.moveTo(0, 0); blade.quadraticCurveTo(size * 0.42, size * 0.45, 0, size); blade.quadraticCurveTo(-size * 0.42, size * 0.45, 0, 0)
  for (let i = 0; i < n; i += 1) {
    const g = new THREE.ShapeGeometry(blade, 3)
    g.rotateX((luck(i, seed) - 0.3) * 2); g.rotateY(luck(i, seed + 1) * 6.28)
    t.mesh(g, 'leaf', LEAVES[i % 4], x + (luck(i, seed + 2) - 0.5) * w, y + (luck(i, seed + 3) - 0.5) * h, z + (luck(i, seed + 4) - 0.5) * d)
  }
}
const disc = (t, r, look, x, y, z, deep = 0.006) => { const m = t.can(r, r, deep, look, x, y, z, 30); m.rotation.x = Math.PI / 2; return m }

export const DECOR = {
  // ── Signs ──
  neonSign(t) {
    const colour = t.look('all', ['glow', 0xff5a8a])[1]
    t.box(t.W * 0.96, 0.012, 0.012, BLACK, 0, middle(t), -t.D / 2 + 0.01, 0)
    write(t, colour, t.W, t.H, 0, middle(t), t.D * 0.2, 'neon')
    t.glow(0, middle(t), t.D, t.W * 1.3, colour, 0.2)
    t.light(0, middle(t), 0.3, colour, 0.5, 1.8)
  },
  /** Out from the wall on an arm, words on both its faces. */
  hangingSign(t) {
    const y = t.z1 + t.H * 0.42
    const high = t.H * 0.8
    const deep = t.D * 0.84
    t.box(0.02, 0.02, t.D, BLACK, 0, t.z2 - 0.02, 0, 0)
    t.box(0.05, 0.16, 0.012, BLACK, 0, t.z2 - 0.06, -t.D / 2 + 0.006, 0)
    t.box(0.035, high, deep, t.look('all', ['satin', 0x26262b]), 0, y, t.D * 0.06, 0.008)
    for (const k of [-1, 1]) t.box(0.006, t.H * 0.18, 0.006, BLACK, 0, t.z2 - t.H * 0.1, t.D * 0.06 + k * deep * 0.38, 0)
    for (const s of [-1, 1]) write(t, 0xf4ead6, deep * 0.86, high * 0.7, s * 0.0195, y, t.D * 0.06, 'plain', [0, s * Math.PI / 2, 0])
  },
  /** Two boards that lean on each other. */
  pavementSign(t) {
    const lean = Math.atan2(t.D / 2 - 0.03, t.H)
    const long = Math.hypot(t.H, t.D / 2)
    const wood = t.look('frame', ['wood'], 'painted')
    for (const s of [-1, 1]) {
      const at = (off, y = 0) => [s * (t.D / 4 + off), middle(t) + y]
      const put = (m, z, y) => { m.position.z = z; m.position.y = y; m.rotation.x = -s * lean }
      const [z, y] = at(0)
      put(t.box(t.W, long, 0.025, wood, 0, 0, 0, 0.004), z, y)
      put(t.box(t.W - 0.09, long - 0.16, 0.006, ['matte', 0x23262a], 0, 0, 0, 0), z + s * 0.013, y + 0.02)
      write(t, 0xf4f0e4, t.W - 0.14, long * 0.4, 0, y + 0.12, z + s * 0.0195, 'chalk', [s > 0 ? -lean : Math.PI + lean, 0, s > 0 ? 0 : Math.PI])
      for (let i = 0; i < 3; i += 1) put(t.box(t.W * (0.5 - i * 0.08), 0.012, 0.002, ['matte', [0xe9b44c, 0xd9d4c9, 0xd9d4c9][i]], 0, 0, 0, 0), z + s * (0.017 + (0.12 + i * 0.09) * Math.sin(lean)), y - 0.12 - i * 0.09)
    }
  },
  /** Dishes and prices on a painted board: lines, as nobody reads them from here. */
  menuBoard(t) {
    const wood = t.look('frame', ['darkWood'], 'painted')
    t.box(t.W, t.H, t.D * 0.7, wood, 0, middle(t), -t.D * 0.15, 0.004)
    t.box(t.W - 0.06, t.H - 0.06, 0.006, t.look('board', ['matte', 0x23262a]), 0, middle(t), t.D * 0.2, 0)
    const n = Math.max(1, Math.round(t.W / 0.55))
    const w = (t.W - 0.1) / n
    const z = t.D * 0.2 + 0.005
    for (let i = 0; i < n; i += 1) {
      const x = -t.W / 2 + 0.05 + (i + 0.5) * w
      t.box(w * 0.5, 0.028, 0.002, ['matte', 0xe9b44c], x - w * 0.15, t.z2 - 0.1, z, 0)
      for (let y = t.z2 - 0.18, k = 0; y > t.z1 + 0.06; y -= 0.062, k += 1) { const long = w * (0.36 + luck(k, i) * 0.24); t.box(long, 0.014, 0.002, WHITE, x - w * 0.4 + long / 2, y, z, 0); t.box(w * 0.1, 0.014, 0.002, WHITE, x + w * 0.37, y, z, 0) }
    }
  },
  wallClock(t) {
    const r = Math.min(t.W, t.H) / 2
    const [y, z] = [middle(t), t.D / 2]
    disc(t, r, t.look('frame', ['satin', 0x26262b]), 0, y, 0, t.D)
    disc(t, r * 0.9, WHITE, 0, y, z + 0.001, 0.004)
    for (let i = 0; i < 12; i += 1) { const a = i * Math.PI / 6; t.box(0.008, r * (i % 3 ? 0.08 : 0.15), 0.002, BLACK, Math.sin(a) * r * 0.76, y + Math.cos(a) * r * 0.76, z + 0.004, 0).rotation.z = -a }
    for (const [a, long, thick] of [[-1.05, 0.46, 0.014], [1.05, 0.68, 0.009]]) t.box(thick, r * long, 0.003, BLACK, Math.sin(a) * r * long / 2, y + Math.cos(a) * r * long / 2, z + 0.006, 0).rotation.z = -a
    disc(t, 0.012, BLACK, 0, y, z + 0.008)
  },
  // ── What makes a room nice ──
  hangingPlant(t) {
    const r = Math.min(t.W, t.D) * 0.3
    const y = t.z1 + Math.min(0.34, t.H * 0.5)
    t.turned([[r * 0.5, 0], [r * 0.9, 0.06], [r, 0.18], [r * 0.92, 0.18]], t.look('pot', ['matte', C.terracotta]), 0, y, 0, 26)
    t.can(r * 0.9, r * 0.9, 0.01, SOIL, 0, y + 0.16, 0, 20)
    for (let i = 0; i < 3; i += 1) { const a = i * 2.09; t.pipe([[Math.sin(a) * r, y + 0.18, Math.cos(a) * r], [0, Math.min(t.z2, y + 0.55), 0]], 0.004, ['matte', 0xcdbb97], 2) }
    if (t.z2 > y + 0.55) t.can(0.004, 0.004, t.z2 - y - 0.55, ['matte', 0xcdbb97], 0, (t.z2 + y + 0.55) / 2, 0, 6)
    for (let i = 0; i < 9; i += 1) { const a = i * 0.7; const down = 0.1 + luck(i, 2) * (y - t.z1); const out = r * (1.15 + luck(i, 3) * 0.3); t.pipe([[Math.sin(a) * r * 0.6, y + 0.2, Math.cos(a) * r * 0.6], [Math.sin(a) * out, y + 0.18, Math.cos(a) * out], [Math.sin(a) * out * 1.05, y - down, Math.cos(a) * out * 1.05]], 0.004, ['leaf', LEAVES[1]], 8); leaves(t, 7, [Math.sin(a) * out, y - down / 2 + 0.06, Math.cos(a) * out], [0.05, down + 0.1, 0.05], 0.085, i) }
    leaves(t, 26, [0, y + 0.2, 0], [r * 1.6, 0.06, r * 1.6], 0.13, 40)
  },
  planter(t) {
    const box = Math.min(0.5, t.H * 0.5)
    t.box(t.W, box, t.D, t.look('pot', ['darkWood'], 'painted'), 0, t.z1 + box / 2, 0, 0.012)
    t.box(t.W - 0.06, 0.02, t.D - 0.06, SOIL, 0, t.z1 + box, 0, 0)
    const up = t.H - box
    leaves(t, Math.min(260, Math.round(t.W * 130)), [0, t.z1 + box + up * 0.36, 0], [t.W - 0.12, up * 0.6, t.D - 0.1], Math.min(0.26, up * 0.45), 3)
  },
  greenWall(t) {
    t.box(t.W, t.H, t.D * 0.4, ['matte', 0x23331f], 0, middle(t), -t.D * 0.3, 0)
    const n = Math.min(700, Math.round(t.W * t.H * 190))
    leaves(t, n, [0, middle(t) - 0.06, t.D * 0.02], [t.W - 0.06, t.H - 0.12, t.D * 0.3], 0.17, 5)
    for (let i = 0; i < t.W * t.H * 5; i += 1) t.crumb(0.022, ['matte', [0xe9b7c4, 0xf2e6c8][i % 2]], (luck(i, 6) - 0.5) * t.W * 0.9, t.z1 + luck(i, 7) * t.H * 0.92 + 0.05, t.D * 0.42)
  },
  /** Half as high as a person, between tables. */
  divider(t) {
    const base = t.look('front', ['darkWood'], 'painted')
    const low = t.H * 0.62
    t.box(t.W, low, t.D, base, 0, t.z1 + low / 2, 0, 0.01)
    t.box(t.W + 0.02, 0.03, t.D + 0.02, t.look('top', ['wood'], 'satin'), 0, t.z1 + low + 0.015, 0, 0.004)
    t.box(t.W - 0.04, t.H - low - 0.05, 0.012, ['glass', 0xd2e3e8], 0, (t.z2 + t.z1 + low) / 2, 0, 0)
    for (const s of [-1, 1]) t.box(0.03, t.H - low, 0.03, METAL, s * (t.W / 2 - 0.015), (t.z2 + t.z1 + low) / 2, 0, 0)
    t.box(t.W, 0.025, 0.03, METAL, 0, t.z2 - 0.012, 0, 0)
  },
  slatScreen(t) {
    const look = t.look('all', ['wood'], 'painted')
    for (const y of [t.z1 + 0.03, t.z2 - 0.03]) t.box(t.W, 0.06, t.D, look, 0, y, 0, 0.004)
    const n = Math.max(3, Math.round(t.W / 0.085))
    for (let i = 0; i < n; i += 1) t.box(0.035, t.H - 0.1, t.D * 0.8, look, ((i + 0.5) / n - 0.5) * (t.W - 0.02), middle(t), 0, 0.003)
  },
  rug(t) {
    const look = t.look('all', ['matte', 0x8a3b2e], 'matte')
    t.box(t.W, 0.012, t.D, look, 0, t.z1 + 0.006, 0, 0)
    for (const [k, c] of [[0.88, 0xe6d9bf], [0.82, null], [0.5, 0xe6d9bf], [0.44, null]]) t.box(t.W - t.D * (1 - k), 0.012, t.D * k, c ? ['matte', c] : look, 0, t.z1 + 0.006 + (1 - k) * 0.006, 0, 0)
  },
  woodStack(t) {
    for (const s of [-1, 1]) t.box(0.03, t.H, t.D, BLACK, s * (t.W / 2 - 0.015), middle(t), 0, 0)
    for (const y of [t.z1 + 0.015, t.z2 - 0.015]) t.box(t.W, 0.03, t.D, BLACK, 0, y, 0, 0)
    const r = 0.052
    for (let y = t.z1 + 0.03 + r, k = 0; y < t.z2 - 0.05 - r; y += r * 1.76, k += 1) for (let x = -t.W / 2 + 0.04 + r + (k % 2) * r; x < t.W / 2 - 0.03 - r; x += r * 2) {
      const q = r * (0.8 + luck(k, Math.round(x * 100)) * 0.2)
      t.can(q, q, t.D * 0.94, ['matte', 0x6b4a32], x, y, 0, 9).rotation.x = Math.PI / 2
      disc(t, q * 0.88, ['matte', [0xd9b283, 0xcfa06b, 0xe0c096][(k + Math.round(x * 10) + 40) % 3]], x, y, t.D * 0.47)
    }
  },
  bookShelf(t) {
    const look = t.look('frame', ['wood'], 'painted')
    for (const s of [-1, 1]) t.box(0.03, t.H, t.D, look, s * (t.W / 2 - 0.015), middle(t), 0, 0.003)
    t.box(t.W, t.H, 0.015, look, 0, middle(t), -t.D / 2 + 0.008, 0)
    const n = Math.max(2, Math.round(t.H / 0.38))
    for (let i = 0; i <= n; i += 1) t.box(t.W, 0.028, t.D, look, 0, t.z1 + 0.014 + i * (t.H - 0.028) / n, 0, 0.003)
    for (let i = 0; i < n; i += 1) {
      const y = t.z1 + 0.028 + i * (t.H - 0.028) / n
      const room = (t.H - 0.028) / n - 0.05
      for (let x = -t.W / 2 + 0.06, k = 0; x < t.W / 2 - 0.09; k += 1) {
        const what = luck(k, i * 7 + 1)
        if (what < 0.62) { const [w, h] = [0.022 + luck(k, i) * 0.024, room * (0.6 + luck(k, i + 3) * 0.35)]; t.box(w, h, t.D * 0.62, ['matte', [0x8a3b2e, 0x2f5a4c, 0xd9b98c, 0x27405e, 0xe6ded0, 0xb5762c][(k * 5 + i) % 6]], x + w / 2, y + h / 2, 0.01, 0); x += w + 0.003 }
        else if (what < 0.85) { t.can(0.045, 0.045, room * 0.6, ['jar', 0xf2ead8], x + 0.055, y + room * 0.3, 0.01, 18); t.can(0.046, 0.046, 0.02, ['metal', C.brass], x + 0.055, y + room * 0.61, 0.01, 18); x += 0.12 }
        else x += 0.09
      }
    }
  },
  /** A line of light under a shelf or along a counter. */
  lightStrip(t) {
    t.box(t.W, t.H, t.D, METAL, 0, middle(t), 0, 0)
    t.box(t.W - 0.01, t.H * 0.5, t.D * 0.8, glow(0xffe0ae), 0, t.z1 - 0.001, 0.002, 0)
    const n = Math.max(1, Math.round(t.W / 0.5))
    for (let i = 0; i < n; i += 1) t.glow(((i + 0.5) / n - 0.5) * t.W, t.z1 - 0.03, 0, 0.7, 0xffce8c, 0.26)
  },
  chandelier(t) {
    const r = Math.min(t.W, t.D) / 2
    const y = t.z1 + Math.min(0.3, t.H * 0.4)
    const look = t.look('frame', ['metal', C.brass], 'satin')
    t.can(0.008, 0.008, t.z2 - y, look, 0, (t.z2 + y) / 2, 0, 10)
    t.turned([[0, -0.1], [0.05, -0.05], [0.03, 0], [0.06, 0.05], [0.02, 0.12], [0.02, 0.2]], look, 0, y, 0, 20)
    const n = r > 0.5 ? 10 : 8
    for (let i = 0; i < n; i += 1) {
      const a = i / n * Math.PI * 2
      const [x, z] = [Math.sin(a) * r * 0.9, Math.cos(a) * r * 0.9]
      t.pipe([[0, y, 0], [x * 0.5, y - 0.1, z * 0.5], [x, y - 0.02, z], [x, y + 0.05, z]], 0.009, look, 18)
      t.can(0.035, 0.02, 0.014, look, x, y + 0.055, z, 16)
      t.can(0.011, 0.011, 0.09, WHITE, x, y + 0.105, z, 10)
      t.ball(0.018, glow(0xffdca0), x, y + 0.17, z).scale.y = 1.7
      t.glow(x, y + 0.17, z, 0.34, 0xffc27a, 0.4)
    }
    t.light(0, y - 0.1, 0, 0xffd2a0, 1.6, 3.4)
  },
  ticketPrinter(t) {
    t.box(t.W, t.H * 0.86, t.D, ['satin', 0x2a2b2f], 0, t.z1 + t.H * 0.43, 0, 0.015)
    t.box(t.W * 0.72, 0.004, 0.02, BLACK, 0, t.z1 + t.H * 0.862, t.D * 0.2, 0)
    t.box(t.W * 0.56, 0.17, 0.002, WHITE, 0, t.z1 + t.H * 0.86 + 0.07, t.D * 0.22, 0).rotation.x = 0.35
    t.can(0.004, 0.004, 0.004, glow(0x5fd08c), t.W * 0.36, t.z1 + t.H * 0.7, t.D / 2 + 0.001, 10).rotation.x = Math.PI / 2
  },
  // ── Safety ──
  fireExtinguisher(t) {
    const r = Math.min(t.W * 0.45, t.D * 0.45)
    const h = t.H
    t.turned([[0, 0], [r, 0.01], [r, h * 0.68], [r * 0.7, h * 0.78], [r * 0.3, h * 0.83], [0, h * 0.84]], RED, 0, t.z1, 0, 28)
    t.can(r * 1.005, r * 1.005, h * 0.22, WHITE, 0, t.z1 + h * 0.42, 0, 28)
    t.box(0.03, 0.05, 0.03, METAL, 0, t.z1 + h * 0.87, 0, 0)
    for (const y of [0.9, 0.96]) t.box(0.02, 0.012, r * 1.5, BLACK, 0, t.z1 + h * y, r * 0.3, 0).rotation.x = (y - 0.9) * 4
    t.pipe([[0.015, t.z1 + h * 0.87, 0], [r * 1.05, t.z1 + h * 0.8, 0.02], [r * 1.12, t.z1 + h * 0.5, 0.03], [r * 1.08, t.z1 + h * 0.25, 0.03]], 0.011, BLACK, 20)
    t.box(t.W * 0.5, 0.02, t.D * 0.4, METAL, 0, t.z1 + h * 0.6, -t.D * 0.3, 0)
  },
  fireBlanket(t) {
    t.box(t.W, t.H, t.D, RED, 0, middle(t), 0, 0.012)
    t.box(t.W * 0.8, t.H * 0.4, 0.003, WHITE, 0, middle(t) + t.H * 0.12, t.D / 2, 0)
    t.box(t.W * 0.3, t.H * 0.22, 0.004, RED, 0, middle(t) + t.H * 0.12, t.D / 2 + 0.001, 0)
    for (const s of [-1, 1]) t.box(0.018, 0.07, 0.006, BLACK, s * t.W * 0.2, t.z1 - 0.02, 0, 0)
  },
  alarmButton(t) {
    t.box(t.W, t.H, t.D, RED, 0, middle(t), 0, 0.008)
    t.box(t.W * 0.66, t.H * 0.5, 0.004, WHITE, 0, middle(t), t.D / 2, 0)
    disc(t, Math.min(t.W, t.H) * 0.11, BLACK, 0, middle(t), t.D / 2 + 0.003)
  },
  /** Green and lit: someone running to a door, and the way. */
  exitSign(t) {
    const [y, h, z] = [middle(t), t.H, t.D / 2 + 0.003]
    t.box(t.W, h, t.D, glow(0x12a05c), 0, y, 0, 0.004)
    const lit = glow(0xf4fff8)
    t.box(h * 0.4, h * 0.66, 0.003, lit, t.W * 0.28, y, z, 0)
    disc(t, h * 0.075, lit, -t.W * 0.02, y + h * 0.25, z, 0.003)
    for (const [x, up, long, a] of [[-0.05, 0.04, 0.3, -0.35], [0.01, -0.18, 0.26, 0.7], [-0.12, -0.2, 0.28, -0.8], [0.04, 0.08, 0.2, 1.1], [-0.12, 0.06, 0.18, 1.9]]) t.box(h * 0.075, h * long, 0.003, lit, t.W * x, y + h * up, z, 0).rotation.z = a
    t.box(t.W * 0.18, h * 0.09, 0.003, lit, -t.W * 0.32, y, z, 0)
    for (const s of [-1, 1]) t.box(h * 0.24, h * 0.08, 0.003, lit, -t.W * 0.25, y + s * h * 0.065, z, 0).rotation.z = -s * 0.75
    t.glow(0, y, t.D, t.W * 1.8, 0x3fe08c, 0.24)
  },
  firstAid(t) {
    t.box(t.W, t.H, t.D, ['satin', 0x1f8a4c], 0, middle(t), 0, 0.02)
    const k = Math.min(t.W, t.H)
    t.box(k * 0.5, k * 0.16, 0.004, WHITE, 0, middle(t), t.D / 2 + 0.001, 0)
    t.box(k * 0.16, k * 0.5, 0.004, WHITE, 0, middle(t), t.D / 2 + 0.001, 0)
    t.box(t.W * 0.24, 0.02, 0.02, WHITE, 0, t.z2 + 0.006, 0, 0)
  },
  wetFloor(t) {
    const lean = Math.atan2(t.D / 2 - 0.01, t.H)
    for (const s of [-1, 1]) {
      const m = t.box(t.W, Math.hypot(t.H, t.D / 2), 0.014, ['satin', 0xf2c21a], 0, middle(t), s * t.D / 4, 0.004)
      m.rotation.x = -s * lean
      const w = new THREE.Shape([[-0.5, -0.42], [0.5, -0.42], [0, 0.45]].map(p => new THREE.Vector2(...p)))
      const g = new THREE.ShapeGeometry(w).scale(t.W * 0.5, t.W * 0.5, 1)
      if (s < 0) g.rotateY(Math.PI)
      const one = t.mesh(g, 'matte', 0x1c1c1e, 0, middle(t) + t.H * 0.1, s * (t.D / 4 + 0.009 - t.H * 0.1 * Math.tan(lean)))
      one.rotation.x = -s * lean
    }
  },
  handNotice(t) {
    t.box(t.W, t.H, t.D, WHITE, 0, middle(t), 0, 0)
    disc(t, t.W * 0.34, ['satin', 0x1f62b0], 0, middle(t) + t.H * 0.12, t.D / 2, 0.003)
    // A hand under drops of water.
    const [w, y, z] = [t.W, middle(t) + t.H * 0.05, t.D / 2 + 0.003]
    t.box(w * 0.26, w * 0.2, 0.003, WHITE, 0, y, z, 0)
    for (let i = 0; i < 4; i += 1) t.box(w * 0.055, w * (0.17 - Math.abs(i - 1.4) * 0.02), 0.003, WHITE, w * (i - 1.5) * 0.068, y + w * 0.17, z, 0)
    t.box(w * 0.055, w * 0.17, 0.003, WHITE, w * 0.17, y + w * 0.04, z, 0).rotation.z = -0.6
    for (const s of [-1, 0, 1]) t.ball(w * 0.026, ['satin', 0xbfe0f5], s * w * 0.12, y + w * (s ? 0.32 : 0.37), z).scale.z = 0.2
    for (let i = 0; i < 2; i += 1) t.box(t.W * (0.7 - i * 0.2), 0.012, 0.002, ['matte', 0x1f62b0], 0, t.z1 + t.H * (0.16 - i * 0.08), t.D / 2 + 0.001, 0)
  },
  smokeDetector(t) {
    const r = Math.min(t.W, t.D) / 2
    t.turned([[0, 0], [r * 0.5, 0], [r * 0.62, t.H * 0.3], [r, t.H * 0.5], [r, t.H], [0, t.H]], WHITE, 0, t.z1, 0, 28)
    t.can(0.005, 0.005, 0.004, glow(0xff3a2a), r * 0.3, t.z1 - 0.001, 0, 10)
  },
  securityCamera(t) {
    const y = t.z1 + t.H * 0.3
    t.box(t.W * 0.5, t.H * 0.5, 0.02, WHITE, 0, t.z2 - t.H * 0.25, -t.D / 2 + 0.01, 0.006)
    t.box(0.025, 0.025, t.D * 0.5, WHITE, 0, t.z2 - t.H * 0.25, -t.D * 0.24, 0)
    const b = t.box(t.W * 0.62, t.H * 0.5, t.D * 0.72, WHITE, 0, y, t.D * 0.08, 0.02)
    b.rotation.x = 0.28
    disc(t, t.H * 0.19, BLACK, 0, y - t.D * 0.1, t.D * 0.43, 0.01).rotation.x = Math.PI / 2 + 0.28
    t.can(0.005, 0.005, 0.006, glow(0xff3a2a), t.W * 0.2, y - t.D * 0.02, t.D * 0.44, 10).rotation.x = Math.PI / 2
  },
  // ── Outdoors ──
  /** Cloth between two posts, round a terrace. */
  barrier(t) {
    for (const s of [-1, 1]) { t.can(0.022, 0.022, t.H, STEEL, s * (t.W / 2 - 0.05), middle(t), 0, 16); t.can(0.15, 0.17, 0.03, STEEL, s * (t.W / 2 - 0.05), t.z1 + 0.015, 0, 28); t.ball(0.03, STEEL, s * (t.W / 2 - 0.05), t.z2, 0) }
    t.box(t.W - 0.16, t.H * 0.7, 0.01, t.look('cloth', ['matte', t.accent]), 0, t.z1 + t.H * 0.54, 0, 0)
    for (const y of [0.19, 0.89]) t.can(0.011, 0.011, t.W - 0.1, STEEL, 0, t.z1 + t.H * y, 0, 10).rotation.z = Math.PI / 2
  },
  bikeRack(t) {
    const n = Math.max(1, Math.round(t.W / 0.6))
    for (let i = 0; i < n; i += 1) { const x = ((i + 0.5) / n - 0.5) * t.W; const d = t.D / 2 - 0.03; t.pipe([[x, t.z1, -d], [x, t.z2 - 0.14, -d], [x, t.z2 - 0.02, -d + 0.12], [x, t.z2 - 0.02, d - 0.12], [x, t.z2 - 0.14, d], [x, t.z1, d]], 0.024, STEEL, 40) }
    for (const s of [-1, 1]) t.box(t.W, 0.02, 0.06, STEEL, 0, t.z1 + 0.01, s * (t.D / 2 - 0.03), 0)
  },
  parkBench(t) {
    const look = t.look('all', ['wood'], 'painted')
    const seat = t.z1 + Math.min(0.45, t.H * 0.55)
    for (const s of [-1, 1]) { const x = s * (t.W / 2 - 0.12); t.pipe([[x, t.z1, t.D * 0.42], [x, seat - 0.04, t.D * 0.4], [x, seat - 0.04, -t.D * 0.2], [x, t.z2, -t.D * 0.44]], 0.02, ['iron', 0x2c2d30], 24); t.pipe([[x, seat - 0.04, -t.D * 0.2], [x, t.z1, -t.D * 0.42]], 0.02, ['iron', 0x2c2d30], 4) }
    for (let i = 0; i < 4; i += 1) t.box(t.W, 0.03, t.D * 0.135, look, 0, seat, t.D * (0.36 - i * 0.16), 0.006)
    for (let i = 0; i < 3; i += 1) t.box(t.W, 0.09, 0.025, look, 0, seat + (t.z2 - seat) * (0.35 + i * 0.27), -t.D * (0.27 + i * 0.065), 0.006).rotation.x = -0.24
  },
  bollard(t) {
    const r = Math.min(t.W, t.D) / 2
    t.can(r * 0.8, r * 0.8, t.H * 0.76, t.look('all', ['satin', 0x2c2d30]), 0, t.z1 + t.H * 0.38, 0, 24)
    t.can(r * 0.72, r * 0.72, t.H * 0.14, glow(0xffe2b0), 0, t.z1 + t.H * 0.83, 0, 24)
    t.can(r, r, t.H * 0.1, t.look('all', ['satin', 0x2c2d30]), 0, t.z2 - t.H * 0.05, 0, 24)
    t.glow(0, t.z1 + t.H * 0.83, 0, 0.8, 0xffcf90, 0.36, 1)
    t.light(0, t.z1 + t.H * 0.8, 0, 0xffd2a0, 0.7, 2)
  },
  /** Clipped to a ball on a stem. */
  potTree(t) {
    const r = Math.min(t.W, t.D) / 2
    const pot = Math.min(0.45, t.H * 0.28)
    t.box(r * 1.3, pot, r * 1.3, t.look('pot', ['matte', 0x4a4d52]), 0, t.z1 + pot / 2, 0, 0.012)
    t.box(r * 1.2, 0.02, r * 1.2, SOIL, 0, t.z1 + pot, 0, 0)
    const y = t.z2 - r
    t.can(0.022, 0.03, Math.max(0.1, y - t.z1 - pot), ['matte', 0x6b4a32], 0, (y + t.z1 + pot) / 2, 0, 12)
    t.ball(r * 0.84, ['matte', 0x33562c], 0, y, 0)
    for (let i = 0; i < 420; i += 1) {
      const up = 1 - 2 * (i + 0.5) / 420; const a = i * 2.39996; const q = Math.sqrt(1 - up * up)
      const g = new THREE.PlaneGeometry(0.075, 0.09).rotateX(luck(i, 1) - 0.5).rotateY(a + luck(i, 2))
      t.mesh(g, 'leaf', LEAVES[i % 4], q * Math.sin(a) * r * 0.88, y + up * r * 0.88, q * Math.cos(a) * r * 0.88)
    }
  },
}
