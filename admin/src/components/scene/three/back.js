// The back of a kitchen in 3D (kinds.js, whose tools these draw with): preparing,
// cold, stores and washing.

import * as THREE from 'three'
import { coldOf } from '@shared/scene/cold.js'
import { coldRoomOf } from '@shared/scene/frame.js'
import { bar, legs, shell } from './hot.js'
import { BLACK, C, DARK, FOOD, GREY, METAL, STEEL, WHITE, glow, luck } from './palette.js'

const PALE = ['steel', 0xf0f2f4]
const DOOR = ['steel', 0xcfd4d8]
const PINE = ['matte', 0xd2b083]
const COLD = 0x9fd8ff

/** Doors side by side, each with its handle; `glass` shows what is behind. */
function doors(t, n, y1, y2, z, { glass, handle = 'up' } = {}) {
  for (let i = 0; i < n; i += 1) {
    const [w, x] = [t.W / n - 0.02, ((i + 0.5) / n - 0.5) * t.W]
    t.box(w, y2 - y1, 0.03, DOOR, x, (y1 + y2) / 2, z, 0.008)
    if (glass) t.box(w - 0.12, y2 - y1 - 0.14, 0.006, ['gloss', 0x1c2a33], x, (y1 + y2) / 2, z + 0.016, 0)
    if (handle === 'up') bar(t, x + (n > 1 && i % 2 ? -1 : 1) * (w / 2 - 0.05), (y1 + y2) / 2, z + 0.014, Math.min(0.4, (y2 - y1) * 0.5), true)
    else bar(t, x, y2 - 0.05, z + 0.014, w * 0.6)
  }
}
const readout = (t, x, y, z, colour = 0x6ad08f) => t.box(0.09, 0.03, 0.004, glow(colour), x, y, z, 0)
/** A chilled bench with doors and pans along its back; `gantry` holds them higher, under a lid of glass. */
function chilled(t, gantry) {
  const top = gantry ? t.z1 + Math.min(0.9, t.H * 0.64) : t.z2
  const base = legs(t, 0.1)
  t.box(t.W, top - base, t.D - 0.03, STEEL, 0, (base + top) / 2, -0.015, 0.01)
  doors(t, Math.max(2, Math.round(t.W / 0.6)), base + 0.04, top - 0.08, t.D / 2 - 0.02)
  const n = Math.max(3, Math.round(t.W / 0.24))
  const [y, z, d] = gantry ? [top + 0.185, -t.D * 0.3, t.D * 0.34] : [top, -t.D * 0.24, t.D * 0.38]
  if (gantry) {
    t.box(t.W, 0.05, t.D * 0.62, t.look('top', ['marble'], 'satin'), 0, top + 0.02, t.D * 0.19, 0.008)
    t.box(t.W, 0.18, d + 0.04, STEEL, 0, top + 0.09, z, 0.008)
    t.box(t.W, t.z2 - y - 0.03, 0.01, ['glass', 0xffffff], 0, (y + t.z2) / 2, z + d / 2 + 0.02, 0)
    t.box(t.W, 0.012, d + 0.06, ['glass', 0xffffff], 0, t.z2 - 0.02, z, 0)
    for (const s of [-1, 1]) t.box(0.015, t.z2 - y, d, STEEL, s * (t.W / 2 - 0.01), (y + t.z2) / 2, z, 0)
  }
  for (let i = 0; i < n; i += 1) {
    const [x, w] = [((i + 0.5) / n - 0.5) * (t.W - 0.04), t.W / n - 0.025]
    t.box(w, 0.016, d, PALE, x, y + 0.004, z, 0)
    t.box(w - 0.025, 0.012, d - 0.03, ['food', FOOD[(i * 3 + 1) % FOOD.length]], x, y + 0.01, z, 0)
    for (let k = 0; k < 7; k += 1) t.crumb(0.016 + luck(k, i) * 0.008, ['food', FOOD[(i * 3 + 1) % FOOD.length]], x + (luck(k, i) - 0.5) * (w - 0.06), y + 0.018, z + (luck(k, i + 6) - 0.5) * (d - 0.08))
  }
  return top
}
/** Shelves between four posts: { heights }. */
function shelves(t, n, look = METAL, wire = true) {
  for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.013, 0.013, t.H, look, x * (t.W / 2 - 0.02), (t.z1 + t.z2) / 2, z * (t.D / 2 - 0.02), 10)
  return Array.from({ length: n }, (_, i) => {
    const y = t.z1 + 0.12 + i * (t.H - 0.17) / Math.max(1, n - 1)
    if (wire) {
      for (const s of [-1, 1]) { t.box(t.W, 0.025, 0.008, look, 0, y, s * (t.D / 2 - 0.02), 0); t.box(0.008, 0.025, t.D, look, s * (t.W / 2 - 0.02), y, 0, 0) }
      for (let x = -t.W / 2 + 0.05; x < t.W / 2 - 0.02; x += 0.045) t.box(0.005, 0.005, t.D - 0.04, look, x, y + 0.012, 0, 0)
    } else t.box(t.W, 0.025, t.D, look, 0, y, 0, 0.004)
    return y + 0.014
  })
}
/** Boxes, tubs and tins along a shelf. */
function stores(t, y, seed, high = 0.3) {
  let x = -t.W / 2 + 0.05
  for (let i = 0; x < t.W / 2 - 0.12; i += 1) {
    const w = Math.min(0.16 + luck(i, seed) * 0.18, t.W / 2 - 0.04 - x)
    const what = Math.floor(luck(i, seed + 7) * 4)
    const h = high * (0.55 + luck(i, seed + 3) * 0.4)
    if (what < 2) t.box(w, h, t.D * 0.74, ['card', C.card], x + w / 2, y + h / 2, 0, 0.004)
    else if (what === 2) { t.box(w, h * 0.8, t.D * 0.7, ['satin', 0xd9e4e8], x + w / 2, y + h * 0.4, 0, 0.012); t.box(w + 0.01, 0.02, t.D * 0.72, ['satin', [0x3f7f9c, 0xc4502a, 0x4f8a57][i % 3]], x + w / 2, y + h * 0.8, 0, 0.006) }
    else for (const z of [-0.12, 0.1]) for (let k = 0; k < Math.floor(h / 0.12); k += 1) { t.can(w * 0.32, w * 0.32, 0.112, ['metal', 0xc3c8cc], x + w / 2, y + 0.058 + k * 0.118, z, 18); t.can(w * 0.325, w * 0.325, 0.07, ['satin', [0xb5301f, 0xe0a22e, 0x3f7a45][(i + k) % 3]], x + w / 2, y + 0.058 + k * 0.118, z, 18) }
    x += w + 0.03
  }
}
/** A tap on a tall sprung hose. */
function spray(t, x, y, z, high) {
  t.can(0.016, 0.016, high * 0.55, METAL, x, y + high * 0.275, z, 12)
  t.pipe([[x, y + high * 0.5, z], [x, y + high * 0.92, z + 0.02], [x, y + high, z + 0.12], [x, y + high * 0.86, z + 0.22], [x, y + high * 0.55, z + 0.23]], 0.014, METAL, 26)
  t.box(0.035, 0.1, 0.045, BLACK, x, y + high * 0.5, z + 0.235, 0.01)
}
const bowl = (t, x, y, z, w, d) => { t.box(w, 0.012, d, METAL, x, y + 0.002, z, 0); t.box(w - 0.05, 0.01, d - 0.05, ['steel', 0x50565c], x, y + 0.005, z, 0); t.can(0.03, 0.03, 0.004, DARK, x, y + 0.012, z, 16) }

export const BACK = {
  // ── Preparing ──
  saladCounter(t) { chilled(t, false) },
  pizzaCounter(t) {
    const top = chilled(t, true)
    for (const x of [-0.3, 0.05]) { t.can(0.15, 0.15, 0.012, ['food', 0xeed9b0], x * t.W, top + 0.05, t.D * 0.2, 28); t.can(0.128, 0.128, 0.004, ['food', 0xc4502a], x * t.W, top + 0.058, t.D * 0.2, 28) }
    for (let i = 0; i < 4; i += 1) t.ball(0.045, ['food', 0xf0e2c4], t.W * 0.3 + (i % 2) * 0.1, top + 0.07, t.D * 0.14 + Math.floor(i / 2) * 0.1)
  },
  /** A spiral in a bowl of dough. */
  doughMixer(t) {
    const { W, D, H, z1 } = t
    const look = t.look('body', WHITE)
    t.box(W, H * 0.42, D, look, 0, z1 + H * 0.24, 0, 0.05)
    t.box(W * 0.62, H * 0.56, D * 0.32, look, 0, z1 + H * 0.68, -D * 0.33, 0.05)
    t.box(W * 0.62, H * 0.2, D * 0.74, look, 0, t.z2 - H * 0.1, -D * 0.08, 0.05)
    const r = Math.min(W * 0.47, D * 0.32)
    t.turned([[r * 0.9, 0], [r, H * 0.06], [r, H * 0.24], [r * 1.03, H * 0.25], [r * 0.96, H * 0.25], [r * 0.95, H * 0.2]], STEEL, 0, z1 + H * 0.44, D * 0.17, 36)
    t.ball(r * 0.86, ['food', 0xf0dfba], 0, z1 + H * 0.58, D * 0.17).scale.set(1, 0.36, 1)
    t.pipe(Array.from({ length: 14 }, (_, i) => [Math.sin(i * 0.9) * r * 0.3, z1 + H * (0.82 - i * 0.017), D * 0.17 + Math.cos(i * 0.9) * r * 0.3]), 0.014, METAL, 60)
    for (let i = 0; i < 9; i += 1) { const a = (i / 8 - 0.5) * Math.PI; t.pipe([[Math.sin(a) * r, z1 + H * 0.7, D * 0.17 + Math.cos(a) * r], [Math.sin(a) * r * 0.75, z1 + H * 0.8, D * 0.17 + Math.cos(a) * r * 0.75]], 0.004, METAL, 2) }
    t.box(W * 0.4, 0.05, 0.01, BLACK, 0, t.z2 - H * 0.1, D * 0.29, 0)
    readout(t, 0, t.z2 - H * 0.1, D * 0.297)
  },
  standMixer(t) {
    const { W, D, H, z1 } = t
    const look = t.look('body', GREY)
    t.box(W, H * 0.07, D, look, 0, z1 + H * 0.035, 0, 0.03)
    t.box(W * 0.42, H * 0.74, D * 0.28, look, 0, z1 + H * 0.42, -D * 0.32, 0.04)
    t.box(W * 0.46, H * 0.24, D * 0.86, look, 0, t.z2 - H * 0.12, -D * 0.04, 0.06)
    const r = Math.min(W * 0.4, D * 0.3)
    t.turned([[r * 0.5, 0], [r * 0.85, H * 0.06], [r, H * 0.2], [r * 1.02, H * 0.3], [r * 1.05, H * 0.31], [r * 0.98, H * 0.31], [r * 0.95, H * 0.26]], STEEL, 0, z1 + H * 0.22, D * 0.13, 36)
    for (const s of [-1, 1]) t.box(W * 0.1, 0.03, D * 0.4, METAL, s * r * 1.04, z1 + H * 0.46, -D * 0.02, 0)
    t.can(0.02, 0.02, H * 0.24, METAL, 0, z1 + H * 0.65, D * 0.13, 12)
    for (const s of [-1, 1]) t.pipe([[0, z1 + H * 0.6, D * 0.13], [s * r * 0.55, z1 + H * 0.46, D * 0.13], [s * r * 0.4, z1 + H * 0.32, D * 0.13], [0, z1 + H * 0.28, D * 0.13]], 0.009, METAL, 20)
    t.knob(0.035, 0, t.z2 - H * 0.13, D * 0.39)
  },
  doughRoller(t) {
    const { W, D, H, z1 } = t
    for (const s of [-1, 1]) t.box(0.05, H, D * 0.7, STEEL, s * (W / 2 - 0.025), z1 + H / 2, 0, 0.01)
    t.box(W, H * 0.12, D, STEEL, 0, z1 + H * 0.06, 0, 0.01)
    for (const [y, z] of [[0.8, 0.02], [0.66, 0.08], [0.4, -0.02], [0.28, 0.06]]) t.can(0.032, 0.032, W - 0.1, WHITE, 0, z1 + H * y, D * z, 20).rotation.z = Math.PI / 2
    t.box(W - 0.1, 0.01, D * 0.5, ['jar', 0xffffff], 0, z1 + H * 0.92, -D * 0.05, 0).rotation.x = 0.5
    t.box(W - 0.1, 0.012, D * 0.62, STEEL, 0, z1 + H * 0.52, D * 0.05, 0).rotation.x = 0.55
    t.can(0.13, 0.13, 0.008, ['food', 0xf0dfba], 0, z1 + H * 0.13, D * 0.26, 26)
    t.box(0.05, 0.08, 0.02, BLACK, W / 2 - 0.025, z1 + H * 0.3, D * 0.36, 0.004)
  },
  slicer(t) {
    const { W, D, H, z1 } = t
    const base = legs(t, 0.03)
    t.box(W * 0.8, H * 0.2, D * 0.9, STEEL, 0, base + H * 0.1, 0, 0.03)
    t.can(H * 0.36, H * 0.36, 0.012, ['steel', 0xe8edf0], -W * 0.06, z1 + H * 0.6, 0, 44).rotation.z = Math.PI / 2 - 0.25
    t.can(H * 0.1, H * 0.1, 0.03, METAL, -W * 0.08, z1 + H * 0.6, 0, 24).rotation.z = Math.PI / 2 - 0.25
    t.box(W * 0.34, 0.012, D * 0.7, STEEL, W * 0.2, z1 + H * 0.42, 0, 0).rotation.z = -0.25
    t.box(W * 0.24, 0.13, 0.15, ['food', 0xc9695a], W * 0.16, z1 + H * 0.6, 0, 0.05).rotation.z = -0.25
    t.can(0.016, 0.016, 0.12, BLACK, W * 0.36, z1 + H * 0.72, D * 0.1, 12)
    for (let i = 0; i < 4; i += 1) t.can(0.06, 0.06, 0.003, ['food', 0xd98272], -W * 0.34 + i * 0.01, base + H * 0.02 + i * 0.004, D * 0.1 + i * 0.012, 20)
    t.knob(0.024, W * 0.2, base + H * 0.1, D * 0.45)
  },
  vegCutter(t) {
    const { W, D, H, z1 } = t
    t.box(W * 0.8, H * 0.52, D * 0.8, STEEL, 0, z1 + H * 0.26, 0, 0.03)
    t.box(W * 0.7, H * 0.26, D * 0.7, GREY, 0, z1 + H * 0.65, 0, 0.05).rotation.x = 0.3
    t.can(0.06, 0.06, H * 0.3, GREY, W * 0.1, z1 + H * 0.84, 0, 20).rotation.x = 0.3
    t.pipe([[-W * 0.3, z1 + H * 0.72, 0], [-W * 0.42, z1 + H * 0.95, D * 0.15], [W * 0.3, z1 + H * 0.98, D * 0.18], [W * 0.38, z1 + H * 0.76, 0]], 0.012, BLACK, 24)
    t.box(W * 0.36, H * 0.16, 0.02, DARK, 0, z1 + H * 0.4, D * 0.4, 0.01)
    for (let i = 0; i < 12; i += 1) t.box(0.03, 0.006, 0.012, ['food', [0xd8582c, 0x7f9e3a][i % 2]], (luck(i, 1) - 0.5) * W * 0.6, z1 + 0.006 + luck(i, 3) * 0.02, D * 0.5 + luck(i, 2) * 0.08, 0).rotation.y = i
    for (const s of [-1, 1]) t.can(0.012, 0.012, 0.01, glow(s > 0 ? 0x5fd08c : 0xff4a3a), s * 0.03, z1 + H * 0.12, D * 0.402, 12).rotation.x = Math.PI / 2
  },
  vacuumPacker(t) {
    const { W, D, H, z1 } = t
    const base = legs(t, 0.02)
    t.box(W, H * 0.46, D, STEEL, 0, base + H * 0.23, 0, 0.015)
    t.box(W * 0.84, 0.012, D * 0.66, DARK, 0, base + H * 0.465, -D * 0.08, 0)
    t.box(W * 0.4, 0.03, D * 0.36, ['food', 0xb0483a], 0, base + H * 0.49, -D * 0.08, 0.01)
    t.box(W * 0.9, 0.016, D * 0.74, ['jar', 0xffffff], 0, z1 + H * 0.78, -D * 0.12, 0.006).rotation.x = -0.6
    t.box(W * 0.8, H * 0.18, 0.006, BLACK, 0, base + H * 0.24, D / 2, 0)
    readout(t, -W * 0.15, base + H * 0.25, D / 2 + 0.005, 0xff5a3a)
    for (let i = 0; i < 3; i += 1) t.can(0.012, 0.012, 0.006, GREY, W * 0.08 + i * 0.05, base + H * 0.24, D / 2 + 0.004, 12).rotation.x = Math.PI / 2
  },
  butcherBlock(t) {
    const top = Math.min(0.22, t.H * 0.3)
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(0.075, t.H - top, 0.075, PINE, x * (t.W / 2 - 0.06), t.z1 + (t.H - top) / 2, z * (t.D / 2 - 0.06), 0.008)
    const n = Math.max(3, Math.round(t.W / 0.1))
    const k = Math.max(3, Math.round(t.D / 0.1))
    for (let i = 0; i < n; i += 1) for (let j = 0; j < k; j += 1) t.box(t.W / n - 0.002, top, t.D / k - 0.002, ['matte', [0xdcbf94, 0xcdab7c, 0xe6cda6][(i * 2 + j) % 3]], ((i + 0.5) / n - 0.5) * t.W, t.z2 - top / 2, ((j + 0.5) / k - 0.5) * t.D, 0)
    // A cleaver left on it, and what was cut.
    t.box(0.17, 0.004, 0.085, ['steel', 0xe8edf0], 0.03, t.z2 + 0.004, 0.08, 0)
    t.can(0.013, 0.013, 0.12, BLACK, -0.115, t.z2 + 0.012, 0.06, 10).rotation.z = Math.PI / 2
    for (let i = 0; i < 5; i += 1) t.box(0.05, 0.03, 0.04, ['food', 0xb0483a], -0.08 + i * 0.055, t.z2 + 0.015, -0.1 + luck(i, 2) * 0.05, 0.01)
  },
  /** Pans and knives on a rail on the wall. */
  potRail(t) {
    const y = t.z2 - 0.03
    const back = -t.D / 2
    t.can(0.011, 0.011, t.W, METAL, 0, y, back + 0.07, 12).rotation.z = Math.PI / 2
    for (const s of [-1, 0, 1]) t.box(0.02, 0.02, 0.07, METAL, s * (t.W / 2 - 0.05), y, back + 0.035, 0)
    const n = Math.max(3, Math.floor(t.W / 0.24))
    for (let i = 0; i < n; i += 1) {
      const x = ((i + 0.5) / n - 0.5) * t.W
      t.pipe([[x, y + 0.012, back + 0.07], [x, y - 0.02, back + 0.095], [x, y - 0.05, back + 0.08]], 0.004, METAL, 8)
      if (i % 3 === 2) { // a ladle
        t.box(0.018, 0.24, 0.006, STEEL, x, y - 0.17, back + 0.08, 0)
        t.ball(0.04, STEEL, x, y - 0.31, back + 0.09).scale.set(1, 0.8, 0.8)
        continue
      }
      const r = Math.min(0.13, t.H * 0.26) * (i % 2 ? 0.8 : 1)
      t.box(0.022, 0.16, 0.01, BLACK, x, y - 0.13, back + 0.08, 0.004)
      const m = t.turned([[0, 0], [r * 0.85, 0], [r, 0.045], [r - 0.005, 0.045], [r * 0.82, 0.006], [0, 0.006]], i % 2 ? ['metal', 0xb87333] : ['metal', 0x4a4b50], x, y - 0.21 - r, back + 0.03, 30)
      m.rotation.x = Math.PI / 2
    }
  },
  // ── Cold and stores ──
  counterFridge(t) {
    const base = legs(t, 0.1)
    shell(t, base, t.z2 - 0.03, STEEL, 0.03)
    t.box(t.W, 0.04, t.D, t.look('top', PALE, 'satin'), 0, t.z2 - 0.02, 0, 0.008)
    t.box(t.W, 0.08, 0.02, STEEL, 0, t.z2 + 0.03, -t.D / 2 + 0.01, 0)
    doors(t, Math.max(1, Math.round(t.W / 0.55)), base + 0.03, t.z2 - 0.13, t.D / 2 - 0.02)
    readout(t, -t.W / 2 + 0.1, t.z2 - 0.08, t.D / 2 - 0.028)
  },
  chestFreezer(t) {
    t.box(t.W, t.H - 0.09, t.D, WHITE, 0, t.z1 + (t.H - 0.09) / 2, 0, 0.03)
    t.box(t.W + 0.01, 0.085, t.D + 0.015, WHITE, 0, t.z2 - 0.043, 0, 0.03)
    t.box(t.W, 0.012, t.D, ['matte', 0x9aa0a6], 0, t.z2 - 0.09, 0, 0)
    bar(t, 0, t.z2 - 0.06, t.D / 2 + 0.006, 0.22)
    t.box(0.2, 0.1, 0.006, ['matte', 0x6d7378], t.W * 0.34, t.z1 + 0.14, t.D / 2, 0)
    t.can(0.01, 0.01, 0.006, glow(0x5fd08c), t.W * 0.42, t.z1 + 0.27, t.D / 2 + 0.002, 12).rotation.x = Math.PI / 2
  },
  /** Tubs under a curve of glass. */
  iceCreamDisplay(t) {
    const top = t.z1 + t.H * 0.72
    t.box(t.W, top - t.z1 - 0.08, t.D, t.look('front', WHITE), 0, (top + t.z1) / 2 + 0.04, 0, 0.02)
    t.box(t.W - 0.06, 0.08, t.D - 0.08, DARK, 0, t.z1 + 0.04, 0, 0)
    const n = Math.max(3, Math.round(t.W / 0.2))
    const k = 2
    const FLAVOURS = [0xf7efdc, 0xe58fa6, 0x5b3420, 0x9ccf9a, 0xf2c94c, 0xc94f6d, 0xe8d0b0, 0x7aa6d8]
    for (let i = 0; i < n; i += 1) for (let j = 0; j < k; j += 1) {
      const [x, z] = [((i + 0.5) / n - 0.5) * (t.W - 0.1), (j - 0.5) * t.D * 0.36 - 0.03]
      t.box((t.W - 0.1) / n - 0.015, 0.02, t.D * 0.34, PALE, x, top + 0.004, z, 0)
      const look = ['food', FLAVOURS[(i * 3 + j * 5) % FLAVOURS.length]]
      for (let q = 0; q < 5; q += 1) t.ball(0.045, look, x + (luck(q, i) - 0.5) * 0.06, top + 0.012, z + (q / 4 - 0.5) * t.D * 0.22)
    }
    t.pipe([[-t.W / 2 + 0.02, top, t.D / 2 - 0.03], [-t.W / 2 + 0.02, t.z2 - 0.1, t.D / 2 - 0.1], [-t.W / 2 + 0.02, t.z2, 0], [-t.W / 2 + 0.02, t.z2, -t.D / 2 + 0.1]], 0.012, METAL, 20)
    t.pipe([[t.W / 2 - 0.02, top, t.D / 2 - 0.03], [t.W / 2 - 0.02, t.z2 - 0.1, t.D / 2 - 0.1], [t.W / 2 - 0.02, t.z2, 0], [t.W / 2 - 0.02, t.z2, -t.D / 2 + 0.1]], 0.012, METAL, 20)
    const high = t.z2 - top
    t.box(t.W - 0.05, high * 0.95, 0.008, ['glass', 0xffffff], 0, top + high * 0.45, t.D / 2 - 0.07, 0).rotation.x = -0.22
    t.box(t.W - 0.04, 0.012, t.D * 0.5, ['glass', 0xffffff], 0, t.z2 - 0.006, -t.D * 0.12, 0)
    t.box(t.W - 0.08, 0.014, 0.02, glow(0xf2fbff), 0, t.z2 - 0.02, -t.D * 0.05, 0)
    t.glow(0, top + 0.12, 0.05, t.W, COLD, 0.2)
  },
  blastChiller(t) {
    const base = legs(t, 0.1)
    shell(t, base, t.z2, STEEL, 0.03)
    const split = t.z2 - 0.2
    doors(t, 1, base + 0.03, split - 0.02, t.D / 2 - 0.02)
    t.box(t.W - 0.02, 0.16, 0.02, BLACK, 0, t.z2 - 0.1, t.D / 2 - 0.02, 0.004)
    t.box(0.18, 0.06, 0.004, glow(0x59b8ff), 0, t.z2 - 0.1, t.D / 2 - 0.008, 0)
    for (let i = 0; i < 3; i += 1) t.can(0.014, 0.014, 0.006, GREY, 0.14 + i * 0.045, t.z2 - 0.1, t.D / 2 - 0.008, 14).rotation.x = Math.PI / 2
  },
  /** A room of white panels, its heavy door open. From above its walls are cut low and its roof is off, as a room's. A freezer is bluer, with strips in its door. */
  coldRoom(t) {
    const cut = Math.min(t.H, 1.1)
    const { door, wall, at, walls: pieces, gaps } = coldRoomOf(t.item)
    const { freezer, temp } = coldOf(t.item)
    const f = t.D / 2
    const panel = freezer ? ['satin', 0xd3e3ee] : WHITE
    const hinge = at - door / 2
    const high = Math.min(2, t.H - 0.12)
    const walls = (y1, y2) => {
      const [h, y] = [y2 - y1, (y1 + y2) / 2]
      if (h < 0.02) return
      for (const p of pieces) t.box(p.size[0], h, p.size[1], panel, p.mid[0], y, p.mid[1], 0)
      // Where its panels meet, but in no opening.
      const whole = (side, v) => !gaps.some(g => { const k = side === 'back' ? 0 : 1; return g.side === side && Math.abs(v - g.mid[k]) < g.size[k] / 2 })
      const [n, k] = [Math.max(2, Math.round(t.W / 1.2)), Math.max(2, Math.round(t.D / 1.2))]
      for (let i = 1; i < n; i += 1) if (whole('back', (i / n - 0.5) * t.W)) t.box(0.008, h, 0.004, GREY, (i / n - 0.5) * t.W, y, -f - 0.001, 0)
      for (let i = 1; i < k; i += 1) for (const s of [-1, 1]) if (whole(s < 0 ? 'left' : 'right', (i / k - 0.5) * t.D)) t.box(0.004, h, 0.008, GREY, s * (t.W / 2 + 0.001), y, (i / k - 0.5) * t.D, 0)
    }
    const leaf = (y1, y2) => {
      const m = t.box(door, y2 - y1, 0.07, panel, hinge - Math.sin(0.25) * door / 2, (y1 + y2) / 2, f + 0.03 + Math.cos(0.25) * door / 2, 0)
      m.rotation.y = -Math.PI / 2 - 0.25
    }
    walls(t.z1, t.z1 + cut)
    const posts = (y1, y2) => { if (y2 > y1) for (const s of [-1, 1]) t.box(0.04, y2 - y1, wall + 0.03, METAL, at + s * (door / 2 + 0.01), (y1 + y2) / 2, f - wall / 2, 0) }
    posts(t.z1, t.z1 + Math.min(cut, high))
    leaf(t.z1 + 0.02, t.z1 + Math.min(cut, high))
    t.box(0.035, 0.05, 0.16, METAL, hinge - Math.sin(0.25) * door * 0.86 + 0.06, t.z1 + 1, f + Math.cos(0.25) * door * 0.86, 0.01)
    t.box(t.W - wall * 2, 0.012, t.D - wall, freezer ? ['steel', 0xb4cbdc] : ['steel', 0xcfd4d8], 0, t.z1 + 0.014, 0, 0)
    t.within('roof', () => {
      walls(t.z1 + cut, t.z2)
      posts(t.z1 + cut, t.z1 + high)
      if (high > cut) leaf(t.z1 + cut, t.z1 + high)
      for (const g of gaps) t.box(g.size[0], t.z2 - t.z1 - high, g.size[1], panel, g.mid[0], (t.z2 + t.z1 + high) / 2, g.mid[1], 0)
      t.box(t.W, 0.08, t.D, panel, 0, t.z2 - 0.04, 0, 0)
      // Strips that keep the cold in, pushed aside for whoever walks through.
      if (freezer) for (let i = 0; i < 4; i += 1) t.box(0.1, high - 0.06, 0.004, ['jar', 0x9fd0e2], at + door / 2 - 0.06 - i * 0.055, t.z1 + (high + 0.06) / 2, f - wall - 0.012 - (i % 2) * 0.008, 0).rotation.y = 0.5
      t.box(t.W * 0.5, 0.02, 0.09, glow(0xf4fbff), 0, t.z2 - 0.09, 0.1, 0)
      // What makes it cold.
      const w = Math.min(0.9, t.W * 0.5)
      t.box(w, 0.26, 0.3, GREY, 0, t.z2 - 0.24, -f + wall + 0.17, 0.02)
      for (const s of [-1, 1]) t.can(0.09, 0.09, 0.01, BLACK, s * w * 0.24, t.z2 - 0.24, -f + wall + 0.325, 24).rotation.x = Math.PI / 2
      // What it is set to, beside the door: on the other side where there is no wall.
      const x = at + (at + door / 2 + 0.34 < t.W / 2 ? 1 : -1) * (door / 2 + 0.2)
      t.box(0.24, 0.13, 0.012, BLACK, x, t.z1 + 1.5, f + 0.006, 0)
      const p = t.words(temp + '°', freezer ? 0x8fd0ff : 0x7ff0b0, 'lit')
      if (p) { const wide = Math.min(0.2, 0.1 * p.shape); t.plane(p.plain, wide, wide / p.shape, x, t.z1 + 1.5, f + 0.0135) }
    })
  },
  iceMachine(t) {
    const base = legs(t, 0.1)
    shell(t, base, t.z2, STEEL, 0.03)
    const split = base + (t.z2 - base) * 0.52
    for (let i = 0; i < 6; i += 1) t.box(t.W * 0.7, 0.012, 0.006, DARK, 0, split + 0.05 + i * 0.03, t.D / 2 - 0.028, 0)
    t.box(t.W - 0.04, (split - base) * 0.86, 0.03, DOOR, 0, base + (split - base) * 0.47, t.D / 2 - 0.02, 0.012).rotation.x = -0.12
    bar(t, 0, split - 0.07, t.D / 2 + 0.005, t.W * 0.5)
    for (let i = 0; i < 10; i += 1) t.box(0.03, 0.03, 0.03, ['jar', 0xe6f4fb], (luck(i, 1) - 0.5) * t.W * 0.5, t.z2 + 0.016, (luck(i, 2) - 0.5) * t.D * 0.3, 0.004).rotation.set(i, i * 2, 0)
    readout(t, t.W * 0.28, t.z2 - 0.06, t.D / 2 - 0.028, 0x59b8ff)
  },
  wireShelving(t) {
    const all = shelves(t, 4)
    all.slice(0, 3).forEach((y, r) => { for (let x = -t.W / 2 + 0.2, i = 0; x < t.W / 2 - 0.12; x += 0.31, i += 1) { if (luck(i, r) < 0.2) continue; t.box(0.27, 0.15, t.D * 0.72, ['jar', 0xeaf3f6], x, y + 0.08, 0, 0.012); t.box(0.24, 0.08 + luck(i, r + 2) * 0.05, t.D * 0.64, ['food', FOOD[(i + r * 2) % FOOD.length]], x, y + 0.06, 0, 0); t.box(0.28, 0.012, t.D * 0.74, ['satin', [0x3f7f9c, 0x4f8a57, 0xc4502a][(i + r) % 3]], x, y + 0.16, 0, 0.004) } })
  },
  storeShelves(t) { shelves(t, 4, ['satin', 0x6d747b], false).slice(0, 3).forEach((y, i) => stores(t, y, i * 11 + 2, (t.H - 0.17) / 3 - 0.06)) },
  /** Flour, rice and sugar on wheels, lids that slope. */
  ingredientBins(t) {
    const n = Math.max(1, Math.round(t.W / 0.36))
    for (let i = 0; i < n; i += 1) {
      const [x, w] = [((i + 0.5) / n - 0.5) * t.W, t.W / n - 0.03]
      for (const a of [-1, 1]) for (const z of [-1, 1]) t.can(0.03, 0.03, 0.025, BLACK, x + a * w * 0.36, t.z1 + 0.03, z * t.D * 0.36, 14).rotation.z = Math.PI / 2
      t.box(w, t.H * 0.76, t.D, WHITE, x, t.z1 + 0.06 + t.H * 0.38, 0, 0.03)
      t.box(w + 0.01, 0.02, t.D * 0.62, ['jar', 0xffffff], x, t.z2 - t.H * 0.08, t.D * 0.19, 0.006).rotation.x = 0.32
      t.box(w + 0.01, 0.03, t.D * 0.42, WHITE, x, t.z2 - 0.02, -t.D * 0.28, 0.01)
      t.box(w * 0.5, 0.09, 0.004, ['satin', [0x3f7f9c, 0xc98a2e, 0x4f8a57][i % 3]], x, t.z1 + t.H * 0.5, t.D / 2 + 0.002, 0)
    }
  },
  breadCrates(t) {
    t.box(t.W, 0.03, t.D, BLACK, 0, t.z1 + 0.13, 0, 0)
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.05, 0.05, 0.035, BLACK, x * (t.W / 2 - 0.07), t.z1 + 0.055, z * (t.D / 2 - 0.07), 16).rotation.z = Math.PI / 2
    const n = Math.max(1, Math.round((t.H - 0.15) / 0.17))
    const h = (t.H - 0.15) / n
    const look = t.look('all', ['satin', 0x2f5f9a])
    for (let i = 0; i < n; i += 1) {
      const y = t.z1 + 0.15 + i * h
      t.box(t.W, 0.012, t.D, look, 0, y + 0.006, 0, 0)
      for (const s of [-1, 1]) { t.box(t.W, h * 0.62, 0.012, look, 0, y + h * 0.31, s * (t.D / 2 - 0.006), 0); t.box(0.012, h * 0.62, t.D, look, s * (t.W / 2 - 0.006), y + h * 0.31, 0, 0) }
      for (let k = 0; k < 12; k += 1) { const m = t.ball(0.055, ['food', [0xc98a4a, 0xd9a05c, 0xb87838][k % 3]], ((k % 4) - 1.5) * t.W * 0.22, y + 0.05, (Math.floor(k / 4) - 1) * t.D * 0.28); m.scale.set(1.2, 0.7, 1) }
    }
  },
  gasBottle(t) {
    const r = Math.min(t.W, t.D) / 2
    const h = t.H
    t.turned([[r * 0.8, 0], [r * 0.82, h * 0.05], [r, h * 0.1], [r, h * 0.62], [r * 0.86, h * 0.74], [r * 0.4, h * 0.8], [0, h * 0.81]], t.look('all', ['satin', 0xc4401f]), 0, t.z1, 0, 34)
    t.can(0.025, 0.025, h * 0.1, ['metal', C.brass], 0, t.z1 + h * 0.84, 0, 14)
    t.can(0.035, 0.035, 0.015, BLACK, 0, t.z1 + h * 0.9, 0, 14)
    for (const a of [0.6, 2.2, 3.8, 5.4]) t.box(0.035, h * 0.18, 0.008, GREY, Math.sin(a) * r * 0.55, t.z1 + h * 0.86, Math.cos(a) * r * 0.55, 0).rotation.y = a
    t.mesh(new THREE.TorusGeometry(r * 0.56, 0.012, 8, 28).rotateX(Math.PI / 2), ...GREY, 0, t.z1 + h * 0.95, 0)
  },
  lockers(t) {
    const n = Math.max(1, Math.round(t.W / 0.3))
    const look = t.look('front', ['satin', 0x4d6b80])
    t.box(t.W, t.H, t.D - 0.02, GREY, 0, (t.z1 + t.z2) / 2, -0.01, 0.006)
    for (let i = 0; i < n; i += 1) for (const k of [0, 1]) {
      const [x, w, h] = [((i + 0.5) / n - 0.5) * t.W, t.W / n - 0.014, (t.H - 0.08) / 2 - 0.012]
      const y = t.z1 + 0.06 + (k + 0.5) * (h + 0.012)
      t.box(w, h, 0.018, look, x, y, t.D / 2 - 0.01, 0.004)
      for (let q = 0; q < 4; q += 1) t.box(w * 0.5, 0.006, 0.004, DARK, x, y + h * 0.4 - q * 0.022, t.D / 2, 0)
      t.box(0.014, 0.05, 0.016, METAL, x + w * 0.36, y, t.D / 2 + 0.004, 0)
    }
  },
  safe(t) {
    const mid = (t.z1 + t.z2) / 2
    const f = t.D / 2
    t.box(t.W, t.H, t.D - 0.03, ['satin', 0x3a3e44], 0, mid, -0.015, 0.012)
    t.box(t.W - 0.05, t.H - 0.05, 0.03, ['satin', 0x4a4f56], 0, mid, f - 0.018, 0.008)
    t.can(0.035, 0.04, 0.03, METAL, -t.W * 0.12, mid + t.H * 0.1, f + 0.012, 28).rotation.x = Math.PI / 2
    for (let i = 0; i < 3; i += 1) t.box(0.15, 0.014, 0.014, METAL, t.W * 0.14, mid - t.H * 0.04, f + 0.02, 0.004).rotation.z = i * Math.PI / 3
    t.box(0.09, 0.05, 0.004, glow(0x5fd08c), -t.W * 0.12, mid + t.H * 0.3, f, 0)
  },
  // ── Washing ──
  /** The box that comes down over a rack, a table each side. */
  hoodWasher(t) {
    const w = Math.min(0.72, t.W * 0.34)
    const top = t.z1 + Math.min(0.88, t.H * 0.6)
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(0.035, top - t.z1, 0.035, METAL, x * (t.W / 2 - 0.05), (top + t.z1) / 2, z * (t.D / 2 - 0.06), 0)
    t.box(t.W, 0.03, t.D - 0.06, STEEL, 0, top - 0.015, 0, 0.004)
    for (const s of [-1, 1]) t.box(t.W, 0.06, 0.014, STEEL, 0, top + 0.02, s * (t.D / 2 - 0.037), 0)
    t.box(w, top - t.z1 - 0.12, t.D - 0.08, STEEL, 0, (top + t.z1) / 2 + 0.05, 0, 0.01)
    t.box(w, 0.42, t.D - 0.06, STEEL, 0, top + 0.27, 0, 0.02)
    t.box(w - 0.02, t.z2 - top - 0.5, 0.12, STEEL, 0, (t.z2 + top) / 2 + 0.24, -t.D / 2 + 0.09, 0.01)
    t.pipe([[-w / 2 - 0.02, top + 0.3, -t.D * 0.3], [-w / 2 - 0.03, top + 0.34, t.D / 2], [w / 2 + 0.03, top + 0.34, t.D / 2], [w / 2 + 0.02, top + 0.3, -t.D * 0.3]], 0.013, METAL, 40)
    t.box(0.12, 0.05, 0.004, glow(0x5fd08c), 0, t.z1 + 0.3, t.D / 2 - 0.036, 0)
    const x = (t.W / 2 + w / 2) / 2
    const [rw, rd] = [Math.min(0.48, t.W / 2 - w / 2 - 0.06), Math.min(0.48, t.D - 0.16)]
    t.box(rw, 0.09, rd, ['satin', 0x3a6ea5], x, top + 0.05, 0, 0.01)
    for (let i = 0; i < 8; i += 1) t.can(0.11, 0.11, 0.008, WHITE, x - rw * 0.4 + i * rw * 0.115, top + 0.14, 0, 28).rotation.z = Math.PI / 2 - 0.15
    bowl(t, -x, top, 0, rw, rd)
    spray(t, -x, top, -t.D / 2 + 0.08, 0.55)
    t.steam(0, top + 0.5, 0, w * 0.4, 0.5, 0.26, 10)
  },
  rinseSink(t) {
    const top = t.z1 + Math.min(0.88, t.H * 0.56)
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(0.035, top - t.z1, 0.035, METAL, x * (t.W / 2 - 0.05), (top + t.z1) / 2, z * (t.D / 2 - 0.06), 0)
    t.box(t.W, 0.05, t.D, STEEL, 0, top - 0.025, 0, 0.008)
    t.box(t.W - 0.1, 0.02, t.D - 0.1, STEEL, 0, t.z1 + 0.2, 0, 0)
    t.box(t.W, 0.1, 0.02, STEEL, 0, top + 0.05, -t.D / 2 + 0.01, 0)
    const w = Math.min(0.55, t.W * 0.46)
    t.box(w, 0.3, t.D * 0.64, STEEL, -t.W / 2 + w / 2 + 0.06, top - 0.18, 0.03, 0.01)
    bowl(t, -t.W / 2 + w / 2 + 0.06, top, 0.03, w, t.D * 0.64)
    for (let i = 0; i < 7; i += 1) t.box(t.W - w - 0.2, 0.004, 0.008, METAL, w / 2 + 0.03, top + 0.003, (i / 6 - 0.5) * t.D * 0.56, 0)
    spray(t, -t.W / 2 + w / 2 + 0.06, top, -t.D / 2 + 0.08, t.z2 - top)
  },
  glasswasher(t) {
    const base = legs(t, 0.04)
    shell(t, base, t.z2, STEEL, 0.03)
    doors(t, 1, base + 0.08, t.z2 - 0.13, t.D / 2 - 0.02, { handle: 'top' })
    t.box(t.W - 0.02, 0.09, 0.02, BLACK, 0, t.z2 - 0.055, t.D / 2 - 0.02, 0.004)
    for (let i = 0; i < 3; i += 1) t.can(0.013, 0.013, 0.006, glow([0x5fd08c, 0xffc34a, 0xe8edf0][i]), (i - 1) * 0.06, t.z2 - 0.055, t.D / 2 - 0.008, 14).rotation.x = Math.PI / 2
    for (let i = 0; i < 6; i += 1) t.turned([[0.022, 0], [0.034, 0.1], [0.032, 0.1], [0.02, 0.006]], ['jar', 0xffffff], ((i % 3) - 1) * 0.1, t.z2, (Math.floor(i / 3) - 0.5) * 0.14 - 0.04, 18)
  },
  mopSink(t) {
    t.box(t.W, t.H * 0.62, t.D, WHITE, 0, t.z1 + t.H * 0.31, 0, 0.03)
    t.box(t.W - 0.09, 0.012, t.D - 0.09, ['steel', 0x8d949a], 0, t.z1 + t.H * 0.62, 0, 0)
    t.can(0.03, 0.03, 0.004, DARK, 0, t.z1 + t.H * 0.63, 0, 16)
    for (let i = 0; i < 6; i += 1) t.box(t.W - 0.12, 0.008, 0.01, METAL, 0, t.z1 + t.H * 0.64, (i / 5 - 0.5) * (t.D - 0.16), 0)
    t.box(t.W, t.H * 0.42, 0.02, STEEL, 0, t.z2 - t.H * 0.17, -t.D / 2 + 0.01, 0)
    for (const s of [-1, 1]) t.can(0.02, 0.02, 0.03, METAL, s * 0.07, t.z2 - 0.02, -t.D / 2 + 0.03, 14).rotation.x = Math.PI / 2
    t.pipe([[0, t.z2 - 0.02, -t.D / 2], [0, t.z2 - 0.01, -t.D / 2 + 0.12], [0, t.z2 - 0.07, -t.D / 2 + 0.15]], 0.012, METAL, 14)
  },
  mopBucket(t) {
    const { W, D, H, z1 } = t
    const look = t.look('all', ['satin', 0xe8b82e])
    const h = Math.min(0.36, H * 0.42)
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.03, 0.03, 0.02, BLACK, x * W * 0.36, z1 + 0.03, z * D * 0.36, 14).rotation.z = Math.PI / 2
    t.box(W * 0.9, h, D * 0.9, look, 0, z1 + 0.06 + h / 2, 0, 0.05)
    t.box(W * 0.76, 0.01, D * 0.76, ['gloss', 0x6f7f86], 0, z1 + 0.055 + h, 0, 0)
    t.box(W * 0.7, 0.2, D * 0.32, look, 0, z1 + h + 0.12, -D * 0.25, 0.03)
    t.box(0.03, 0.34, 0.03, look, W * 0.3, z1 + h + 0.32, -D * 0.25, 0.008).rotation.x = -0.35
    t.can(0.012, 0.012, H - 0.16, ['wood'], -0.03, z1 + 0.16 + (H - 0.16) / 2, 0.05, 10).rotation.x = -0.12
    for (let i = 0; i < 12; i += 1) t.pipe([[-0.03, z1 + h + 0.1, 0.1], [-0.03 + Math.sin(i) * 0.05, z1 + h + 0.02, 0.1 + Math.cos(i) * 0.05], [-0.03 + Math.sin(i) * 0.075, z1 + h - 0.06, 0.1 + Math.cos(i) * 0.075]], 0.007, ['matte', 0xe6e0d2], 6)
  },
  /** Where guests leave their trays: a hole for each sort of waste. */
  wasteStation(t) {
    const n = Math.max(1, Math.round(t.W / 0.45))
    const look = t.look('front', ['darkWood'], 'painted')
    t.box(t.W, t.H - 0.03, t.D, look, 0, t.z1 + (t.H - 0.03) / 2, 0, 0.008)
    t.box(t.W + 0.02, 0.03, t.D + 0.02, t.look('top', ['satin', 0x3a3c40], 'satin'), 0, t.z2 - 0.015, 0, 0.006)
    for (let i = 0; i < n; i += 1) {
      const [x, w] = [((i + 0.5) / n - 0.5) * t.W, t.W / n]
      t.box(w - 0.03, t.H * 0.62, 0.014, look, x, t.z1 + t.H * 0.36, t.D / 2 + 0.004, 0.006)
      t.box(w * 0.66, 0.15, 0.012, STEEL, x, t.z2 - 0.17, t.D / 2 + 0.004, 0)
      t.box(w * 0.58, 0.11, 0.008, ['matte', 0x111113], x, t.z2 - 0.17, t.D / 2 + 0.008, 0)
      t.box(w * 0.4, 0.05, 0.004, ['satin', [0x4f8a57, 0x3a6ea5, 0x6d6f74][i % 3]], x, t.z1 + t.H * 0.55, t.D / 2 + 0.013, 0)
      t.can(0.012, 0.012, 0.012, METAL, x + w * 0.38, t.z1 + t.H * 0.4, t.D / 2 + 0.014, 10).rotation.x = Math.PI / 2
    }
    for (let i = 0; i < 6; i += 1) t.box(0.4, 0.014, 0.28, ['satin', 0x7a4a2f], 0, t.z2 + 0.008 + i * 0.016, 0, 0.004)
  },
  wheeledBin(t) {
    const { W, D, H, z1 } = t
    const look = t.look('all', ['satin', 0x3c4a42])
    const g = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2 * 0.82, 1, 4).rotateY(Math.PI / 4).scale(W * 0.94, H * 0.84, D * 0.86).toNonIndexed()
    g.computeVertexNormals()
    t.mesh(g, look[0], look[1], 0, z1 + H * 0.46, 0.01)
    t.box(W, 0.05, D * 0.92, look, 0, z1 + H * 0.92, 0.01, 0.02).rotation.x = 0.05
    for (const s of [-1, 1]) t.can(0.1, 0.1, 0.05, BLACK, s * W * 0.42, z1 + 0.1, -D * 0.36, 22).rotation.z = Math.PI / 2
    t.can(0.016, 0.016, W * 0.8, look, 0, z1 + H * 0.93, -D * 0.47, 12).rotation.z = Math.PI / 2
  },
  soapTowels(t) {
    const back = -t.D / 2
    t.box(t.W * 0.62, t.H * 0.72, t.D * 0.9, STEEL, t.W * 0.18, t.z2 - t.H * 0.36, back + t.D * 0.45, 0.02)
    t.box(t.W * 0.36, 0.05, 0.006, ['matte', 0xfffdf4], t.W * 0.18, t.z2 - t.H * 0.76, back + t.D * 0.45, 0)
    t.box(t.W * 0.3, t.H * 0.5, t.D * 0.7, ['jar', 0xffffff], -t.W * 0.32, t.z2 - t.H * 0.28, back + t.D * 0.35, 0.012)
    t.box(t.W * 0.24, t.H * 0.26, t.D * 0.5, ['gloss', 0xe58fa6], -t.W * 0.32, t.z2 - t.H * 0.36, back + t.D * 0.32, 0.008)
    t.box(t.W * 0.3, 0.04, t.D * 0.85, WHITE, -t.W * 0.32, t.z2 - t.H * 0.56, back + t.D * 0.42, 0.01)
  },
}
