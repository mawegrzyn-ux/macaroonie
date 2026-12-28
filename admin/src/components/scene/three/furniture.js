// Seats, lamps and the coffee bar in 3D (kinds.js, whose tools these draw with),
// at any size. Those with a file are drawn from it by kinds.js.

import { BLACK, C, DARK, GREY, METAL, STEEL, WHITE, glow } from './palette.js'

export const FURNITURE = {
  /** A bench for two or more with a padded back: another one back to back makes the usual pair. */
  booth(t) {
    const { W, D, H, z1 } = t
    const [seat, wood] = [t.look('seat', ['leather', 0xd59a63]), t.look('frame', ['wood'], 'painted')]
    const up = H / 1.15
    t.box(W - 0.06, 0.1, D - 0.12, DARK, 0, z1 + 0.05, -0.02, 0)
    t.box(W - 0.02, 0.24, D - 0.08, wood, 0, z1 + 0.22, -0.02, 0.006)
    t.box(W - 0.04, 0.13, D - 0.13, seat, 0, z1 + 0.405, 0.045, 0.05)
    const n = Math.max(1, Math.round(W / 0.6))
    for (let i = 0; i < n; i += 1) t.box(W / n - 0.012, 0.6 * up, 0.12, seat, -W / 2 + (i + 0.5) * W / n, z1 + 0.46 + 0.3 * up, -D / 2 + 0.14, 0.045).rotation.x = -0.1
    t.box(W, H - 0.02, 0.05, wood, 0, z1 + H / 2 - 0.01, -D / 2 + 0.025, 0.006)
    t.box(W + 0.02, 0.03, 0.09, wood, 0, z1 + H - 0.015, -D / 2 + 0.045, 0.006)
    for (const s of [-1, 1]) t.box(0.035, 0.6, D - 0.02, wood, s * (W / 2 - 0.018), z1 + 0.3, 0, 0.006)
  },
  /** An oven for ten trays, on a stand with more of them. */
  combiOven(t) {
    const { W, D, z1 } = t
    const stand = z1 + t.H * 0.4
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(0.04, stand - z1, 0.04, STEEL, x * (W / 2 - 0.03), (z1 + stand) / 2, z * (D / 2 - 0.05), 0)
    t.box(W - 0.04, 0.025, D - 0.06, STEEL, 0, stand, 0, 0)
    for (let i = 0; i < 4; i += 1) t.box(W - 0.12, 0.012, D - 0.12, METAL, 0, z1 + (stand - z1) * (0.22 + i * 0.18), 0, 0)
    const [y, h] = [stand + 0.02, t.z2 - stand - 0.1]
    const f = D / 2
    t.box(W, h, D - 0.06, STEEL, 0, y + h / 2, -0.03)
    t.box(W * 0.74, h - 0.1, 0.05, STEEL, -W * 0.115, y + h / 2 - 0.01, f - 0.035, 0.014)
    t.box(W * 0.58, h - 0.28, 0.012, ['gloss', 0x0c0d10], -W * 0.1, y + h / 2 - 0.01, f - 0.006, 0.004)
    for (let i = 0; i < 9; i += 1) t.box(W * 0.54, 0.006, 0.004, METAL, -W * 0.1, y + 0.2 + i * (h - 0.36) / 8.4, f + 0.002, 0)
    t.box(W * 0.5, 0.02, 0.004, glow(0xffb765), -W * 0.1, y + h - 0.19, f + 0.002, 0)
    t.box(W * 0.2, h - 0.1, 0.03, BLACK, W * 0.385, y + h / 2 - 0.01, f - 0.035, 0.008)
    t.box(W * 0.16, h * 0.19, 0.004, glow(0x2f7fb8), W * 0.385, y + h * 0.74, f - 0.018, 0)
    t.knob(0.032, W * 0.385, y + h * 0.5, f - 0.02, 0.6)
    t.pipe([[W * 0.235, y + h * 0.28, f], [W * 0.235, y + h * 0.3, f + 0.05], [W * 0.235, y + h * 0.64, f + 0.05], [W * 0.235, y + h * 0.66, f]], 0.012, METAL)
    t.can(0.035, 0.035, 0.09, METAL, W * 0.3, y + h + 0.04, -D * 0.25)
  },
  /** A coffee machine with a group for every 36 cm or so. */
  coffeeMachine(t) {
    const { W, D } = t
    const k = t.H / 0.55
    const at = v => t.z1 + v * k
    const groups = Math.max(1, Math.min(4, Math.round(W / 0.36)))
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.02, 0.025, 0.06 * k, BLACK, x * (W / 2 - 0.07), at(0.03), z * (D / 2 - 0.08))
    t.box(W, 0.09 * k, D, STEEL, 0, at(0.105), 0)
    t.box(W - 0.1, 0.012, D * 0.42, ['grate', 0xffffff], 0, at(0.153), D * 0.26, 0)
    t.box(W - 0.04, 0.3 * k, D * 0.46, STEEL, 0, at(0.29), -D * 0.25, 0.01)
    t.box(W, 0.13 * k, D * 0.86, t.look('body', ['satin', 0xb23a2a]), 0, at(0.46), -D * 0.03, 0.03)
    t.box(W - 0.06, 0.012, D * 0.7, STEEL, 0, at(0.532), -D * 0.06, 0)
    for (let i = 0; i < groups; i += 1) {
      const x = (i - (groups - 1) / 2) * W * 0.8 / groups
      t.can(0.042, 0.048, 0.07, METAL, x, at(0.36), D * 0.2)
      t.can(0.038, 0.034, 0.035, METAL, x, at(0.31), D * 0.2)
      t.can(0.013, 0.016, 0.15, BLACK, x, at(0.305), D * 0.2 + 0.11).rotation.x = Math.PI / 2 - 0.16
      for (const s of [-1, 1]) t.can(0.006, 0.006, 0.03, METAL, x + s * 0.014, at(0.28), D * 0.2)
    }
    for (const x of [-1, 1]) {
      t.pipe([[x * W * 0.43, at(0.43), D * 0.32], [x * W * 0.44, at(0.38), D * 0.42], [x * W * 0.42, at(0.24), D * 0.43], [x * W * 0.4, at(0.2), D * 0.4]], 0.006, METAL)
      t.knob(0.026, x * W * 0.43, at(0.465), D * 0.4)
    }
    for (let i = 0; i < 4; i += 1) t.can(0.008, 0.008, 0.004, GREY, (i - 1.5) * 0.035, at(0.46), D * 0.402).rotation.x = Math.PI / 2
    const cups = Math.floor((W - 0.12) / 0.095)
    for (let i = 0; i < cups * 2; i += 1) t.turned([[0, 0], [0.024, 0.002], [0.04, 0.05], [0.036, 0.05], [0.02, 0.006]], WHITE, (i % cups - (cups - 1) / 2) * 0.095, at(0.538), -D * 0.2 + (i >= cups ? 0.1 : 0), 18)
  },
  /** A glass globe on a cable from the ceiling. */
  globeLamp(t) {
    const high = Math.min(t.W, t.H)
    t.model('globeLamp', { high, lit: 'globe' })
    if (t.H > high + 0.05) {
      t.can(0.004, 0.004, t.H - high, ['satin', C.black], 0, t.z1 + high + (t.H - high) / 2, 0, 6)
      t.can(0.05, 0.055, 0.03, t.look('frame', METAL, 'satin'), 0, t.z2 - 0.015, 0, 20)
    }
    t.glow(0, t.z1 + high * 0.45, 0, t.W * 3.4, 0xffc27a, 0.35)
    t.light(0, t.z1 + high * 0.3, 0, 0xffc88a, 1.6, 4)
  },
}
