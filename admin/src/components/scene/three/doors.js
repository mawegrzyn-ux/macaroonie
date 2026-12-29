// Doors, shop fronts and what is part of the building, in 3D (kinds.js, whose
// tools these draw with). What makes a hole in its wall is in CUTS (floor.js).

import { frame } from './climbing.js'
import { BLACK, DARK, GREY, METAL, STEEL, WHITE, glow } from './palette.js'

const PANE = ['glass', 0xc4dbe4]
const mid = t => (t.z1 + t.z2) / 2
/** A handle on both faces of a door. */
const handles = (t, x, y, long) => { for (const s of [-1, 1]) { t.can(0.013, 0.013, long, METAL, x, y, s * 0.055, 12); for (const k of [-1, 1]) t.box(0.016, 0.016, 0.05, METAL, x, y + k * long * 0.38, s * 0.03, 0) } }

export const DOORS = {
  glassDoor(t) {
    const look = t.look('frame', ['satin', 0x26262b], 'satin')
    frame(t, 0, look)
    const n = t.W > 1.3 ? 2 : 1
    const w = (t.W - 0.12) / n
    for (let i = 0; i < n; i += 1) {
      const x = (i - (n - 1) / 2) * w
      t.box(w - 0.06, t.H - 0.2, 0.012, PANE, x, mid(t) - 0.02, 0, 0)
      for (const s of [-1, 1]) t.box(0.05, t.H - 0.08, 0.045, look, x + s * (w / 2 - 0.028), mid(t) - 0.035, 0, 0)
      t.box(w - 0.02, 0.12, 0.045, look, x, t.z1 + 0.065, 0, 0)
      t.box(w - 0.02, 0.06, 0.045, look, x, t.z2 - 0.1, 0, 0)
      handles(t, x + (n === 2 && i ? -1 : 1) * (w / 2 - 0.1), t.z1 + 1.1, Math.min(0.9, t.H * 0.42))
    }
  },
  /** A kitchen's door: a round window, plates where feet and hands push it. */
  swingDoor(t) {
    frame(t, 0, METAL)
    const n = t.W > 1.3 ? 2 : 1
    const w = (t.W - 0.12) / n
    const look = t.look('all', ['satin', 0xdfe3e6])
    for (let i = 0; i < n; i += 1) {
      const x = (i - (n - 1) / 2) * w
      t.box(w - 0.012, t.H - 0.08, 0.04, look, x, mid(t) - 0.03, 0, 0.004)
      for (const s of [-1, 1]) {
        t.box(w - 0.05, 0.3, 0.004, STEEL, x, t.z1 + 0.2, s * 0.022, 0)
        t.box(0.09, 0.3, 0.004, STEEL, x + (n === 2 && i ? -1 : 1) * (w / 2 - 0.09), t.z1 + 1.1, s * 0.022, 0)
        t.can(0.15, 0.15, 0.012, METAL, x, t.z1 + 1.55, s * 0.022, 30).rotation.x = Math.PI / 2
        t.can(0.125, 0.125, 0.016, ['gloss', 0x9fb6c0], x, t.z1 + 1.55, s * 0.022, 30).rotation.x = Math.PI / 2
      }
    }
  },
  stripCurtain(t) {
    t.box(t.W, 0.06, 0.05, STEEL, 0, t.z2 - 0.03, 0, 0)
    const n = Math.max(3, Math.round(t.W / 0.13))
    for (let i = 0; i < n; i += 1) t.box(t.W / n + 0.02, t.H - 0.08, 0.004, ['jar', 0x9fd0e2], ((i + 0.5) / n - 0.5) * t.W, mid(t) - 0.03, (i % 2 ? 1 : -1) * 0.008, 0).rotation.y = i % 2 ? 0.08 : -0.08
  },
  /** Glass from the floor to the top, posts between. */
  shopFront(t) {
    const look = t.look('frame', ['satin', 0x26262b], 'satin')
    frame(t, 0, look)
    t.box(t.W, 0.18, 0.09, look, 0, t.z1 + 0.09, 0, 0)
    t.box(t.W - 0.1, t.H - 0.22, 0.012, PANE, 0, mid(t) + 0.07, 0, 0)
    const n = Math.max(1, Math.round(t.W / 1.25))
    for (let i = 1; i < n; i += 1) t.box(0.05, t.H, 0.07, look, (i / n - 0.5) * t.W, mid(t), 0, 0)
    if (t.H > 2.3) t.box(t.W, 0.05, 0.07, look, 0, t.z1 + 2.1, 0, 0)
  },
  /** Rolled up, its foot hanging down a little. */
  rollerShutter(t) {
    const look = t.look('all', ['metal', 0xb4babf], 'metal')
    t.box(t.W, 0.26, Math.max(0.24, t.D), look, 0, t.z2 - 0.13, 0, 0.01)
    for (const s of [-1, 1]) t.box(0.06, t.H - 0.26, 0.08, METAL, s * (t.W / 2 - 0.03), mid(t) - 0.13, 0, 0)
    const n = Math.max(2, Math.round(t.H * 0.16 / 0.075))
    for (let i = 0; i < n; i += 1) t.box(t.W - 0.1, 0.07, 0.022, look, 0, t.z2 - 0.3 - i * 0.075, 0, 0.008)
    t.box(t.W - 0.1, 0.04, 0.04, DARK, 0, t.z2 - 0.3 - n * 0.075, 0, 0)
  },
  /** Striped cloth that slopes out over a window, a door or a bar. */
  awning(t) {
    const cloth = t.look('cloth', ['matte', t.accent])
    const drop = t.H * 0.62
    const long = Math.hypot(t.D, drop)
    const n = Math.max(3, Math.round(t.W / 0.22)) | 1
    for (let i = 0; i < n; i += 1) {
      const [x, look] = [((i + 0.5) / n - 0.5) * t.W, i % 2 ? ['matte', 0xf4efe4] : cloth]
      t.box(t.W / n, 0.012, long, look, x, t.z2 - drop / 2, 0, 0).rotation.x = Math.atan2(drop, t.D)
      t.box(t.W / n, t.H - drop, 0.01, look, x, t.z2 - drop - (t.H - drop) / 2, t.D / 2, 0)
      t.can(t.W / n / 2, t.W / n / 2, 0.01, look, x, t.z1, t.D / 2, 14).rotation.x = Math.PI / 2
    }
    t.box(t.W, 0.05, 0.05, METAL, 0, t.z2, -t.D / 2 + 0.025, 0)
    for (const s of [-1, 1]) t.pipe([[s * (t.W / 2 - 0.02), t.z1 + 0.05, -t.D / 2], [s * (t.W / 2 - 0.02), t.z2 - drop, t.D / 2 - 0.02]], 0.012, METAL, 4)
  },
  radiator(t) {
    const look = t.look('all', WHITE)
    const n = Math.max(3, Math.round(t.W / 0.065))
    for (let i = 0; i < n; i += 1) t.box(t.W / n - 0.012, t.H, t.D * 0.8, look, ((i + 0.5) / n - 0.5) * t.W, mid(t), t.D * 0.08, 0.012)
    for (const y of [0.1, 0.9]) t.box(t.W - 0.04, 0.03, t.D * 0.4, look, 0, t.z1 + t.H * y, -t.D * 0.1, 0)
    t.can(0.022, 0.022, 0.07, BLACK, t.W / 2 + 0.03, t.z1 + 0.08, 0, 14).rotation.z = Math.PI / 2
  },
  airCon(t) {
    t.box(t.W, t.H, t.D, WHITE, 0, mid(t), 0, 0.03)
    t.box(t.W - 0.08, 0.03, 0.02, DARK, 0, t.z1 + 0.05, t.D / 2 - 0.004, 0)
    t.box(t.W - 0.1, 0.012, 0.05, GREY, 0, t.z1 + 0.025, t.D / 2 + 0.01, 0).rotation.x = 0.5
    t.box(0.07, 0.02, 0.004, glow(0x5fd08c), t.W / 2 - 0.1, t.z1 + t.H * 0.4, t.D / 2, 0)
  },
  airDuct(t) {
    const r = Math.min(t.H * 0.72, t.D) / 2
    const y = t.z1 + r
    const n = Math.max(1, Math.round(t.W / 0.9))
    t.can(r, r, t.W, ['metal', 0xc3c9ce], 0, y, 0, 30).rotation.z = Math.PI / 2
    for (let i = 0; i <= n; i += 1) t.can(r + 0.012, r + 0.012, 0.04, METAL, (i / n - 0.5) * (t.W - 0.04), y, 0, 30).rotation.z = Math.PI / 2
    for (let i = 0; i < n; i += 1) { const x = ((i + 0.5) / n - 0.5) * t.W; t.box(0.3, 0.02, r * 0.9, DARK, x, t.z1 + 0.004, 0, 0); t.can(0.005, 0.005, Math.max(0.02, t.z2 - y - r), METAL, x, (t.z2 + y + r) / 2, 0, 6) }
  },
}
