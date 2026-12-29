// Toilets in 3D (kinds.js, whose tools these draw with).

import { BLACK, DARK, GREY, METAL, STEEL, WHITE } from './palette.js'

const CHINA = ['gloss', 0xf4f4f1]
const GLASS = ['steel', 0xdfe9ee]
/** A toilet with its cistern, its back at `back`. */
function pan(t, x, back, w = 0.37, d = 0.68, high = 0.8) {
  const y = t.z1
  t.box(w, high * 0.46, 0.17, CHINA, x, y + high * 0.75, back + 0.09, 0.03)
  t.can(0.022, 0.022, 0.01, METAL, x, y + high * 0.985, back + 0.09, 16)
  const mid = back + 0.17 + (d - 0.17) / 2
  const out = (d - 0.17) / w
  t.turned([[0.1, 0], [0.11, 0.05], [0.1, 0.16], [w * 0.4, 0.3], [w / 2, 0.38], [w / 2, 0.4], [w * 0.36, 0.4], [w * 0.3, 0.3], [0, 0.27]], CHINA, x, y, mid, 32).scale.z = out
  t.box(0.2, 0.36, 0.2, CHINA, x, y + 0.18, back + 0.2, 0.03)
  t.can(w / 2 + 0.004, w / 2 + 0.004, 0.022, WHITE, x, y + 0.412, mid, 32).scale.z = out
}
const roll = (t, x, y, z) => { t.can(0.055, 0.055, 0.1, WHITE, x, y, z, 20).rotation.z = Math.PI / 2; t.box(0.1, 0.1, 0.004, WHITE, x, y - 0.06, z + 0.054, 0) }
const rail = (t, points) => t.pipe(points, 0.017, STEEL, 24)

export const WASHROOM = {
  toilet(t) { pan(t, 0, -t.D / 2, t.W, t.D, t.H) },
  /** Walls round a toilet, its door a little open. */
  toiletCubicle(t) {
    const look = t.look('all', ['satin', 0x4d6b80])
    const [y, high] = [t.z1 + 0.14 + (t.H - 0.14) / 2, t.H - 0.14]
    for (const s of [-1, 1]) t.box(0.025, high, t.D, look, s * (t.W / 2 - 0.0125), y, 0, 0)
    for (const s of [-1, 1]) t.box(0.12, high, 0.025, look, s * (t.W / 2 - 0.06), y, t.D / 2 - 0.0125, 0)
    t.box(t.W, 0.04, 0.035, STEEL, 0, t.z2 - 0.02, t.D / 2 - 0.0125, 0)
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.018, 0.018, 0.14, STEEL, x * (t.W / 2 - 0.02), t.z1 + 0.07, z * (t.D / 2 - 0.03), 10)
    const w = t.W - 0.26
    const a = 0.7 // how far it is open, into it
    const [hx, hz] = [-t.W / 2 + 0.125, t.D / 2 - 0.0125]
    const at = far => [hx + Math.cos(a) * far, hz - Math.sin(a) * far]
    t.box(w, high - 0.06, 0.022, look, at(w / 2)[0], y - 0.02, at(w / 2)[1], 0).rotation.y = a
    t.ball(0.024, STEEL, at(w - 0.07)[0] + 0.02, t.z1 + 1.02, at(w - 0.07)[1] + 0.02)
    pan(t, 0.02, -t.D / 2)
    roll(t, t.W / 2 - 0.1, t.z1 + 0.75, -t.D / 2 + 0.55)
  },
  /** Room beside it, and rails to hold. */
  toiletRails(t) {
    const back = -t.D / 2
    const x = -t.W / 2 + 0.5
    pan(t, x, back)
    rail(t, [[x - 0.4, t.z1 + 0.5, back + 0.03], [x - 0.4, t.z1 + 1.15, back + 0.03]])
    for (const s of [-1, 1]) rail(t, [[x + s * 0.34, t.z1 + 0.82, back], [x + s * 0.34, t.z1 + 0.84, back + 0.6], [x + s * 0.34, t.z1 + 0.76, back + 0.68], [x + s * 0.34, t.z1 + 0.68, back + 0.6], [x + s * 0.34, t.z1 + 0.66, back]])
    roll(t, x + 0.34, t.z1 + 0.6, back + 0.45)
    const b = t.W / 2 - 0.25
    t.box(0.42, 0.14, 0.34, CHINA, b, t.z1 + 0.76, back + 0.17, 0.05)
    t.box(0.32, 0.01, 0.22, GREY, b, t.z1 + 0.831, back + 0.19, 0)
    t.pipe([[b, t.z1 + 0.83, back + 0.05], [b, t.z1 + 0.95, back + 0.06], [b, t.z1 + 0.93, back + 0.16]], 0.012, METAL, 12)
    t.pipe([[t.W / 2 - 0.02, t.z1 + 2, back + 0.05], [t.W / 2 - 0.02, t.z1 + 0.2, back + 0.05]], 0.003, ['satin', 0xc4301f], 4)
    t.can(0.02, 0.012, 0.05, ['satin', 0xc4301f], t.W / 2 - 0.02, t.z1 + 0.2, back + 0.05, 12)
  },
  urinal(t) {
    const back = -t.D / 2
    t.box(t.W, t.H, t.D * 0.4, CHINA, 0, (t.z1 + t.z2) / 2, back + t.D * 0.2, 0.05)
    t.box(t.W, t.H * 0.36, t.D, CHINA, 0, t.z1 + t.H * 0.18, 0, 0.07)
    t.box(t.W * 0.7, t.H * 0.7, 0.01, GREY, 0, t.z1 + t.H * 0.58, back + t.D * 0.405, 0)
    t.box(t.W * 0.66, 0.01, t.D * 0.5, GREY, 0, t.z1 + t.H * 0.362, t.D * 0.16, 0)
    t.can(0.014, 0.014, 0.16, METAL, 0, t.z2 + 0.06, back + 0.04, 12)
    t.box(0.06, 0.09, 0.03, METAL, 0, t.z2 + 0.14, back + 0.03, 0.006)
  },
  /** Basins in a long top, a mirror along the wall over them. */
  washBasins(t) {
    const top = t.z1 + Math.min(0.86, t.H * 0.5)
    const n = Math.max(1, Math.round(t.W / 0.7))
    t.box(t.W, 0.05, t.D, t.look('top', ['marble'], 'satin'), 0, top - 0.025, 0, 0.008)
    t.box(t.W - 0.02, 0.2, t.D - 0.08, t.look('front', ['darkWood'], 'painted'), 0, top - 0.15, -0.03, 0.006)
    t.box(t.W, t.z2 - top - 0.18, 0.02, GLASS, 0, (t.z2 + top + 0.18) / 2, -t.D / 2 + 0.012, 0)
    for (let i = 0; i < n; i += 1) {
      const x = ((i + 0.5) / n - 0.5) * t.W
      t.turned([[0.06, 0], [0.16, 0.05], [0.19, 0.11], [0.18, 0.11], [0.14, 0.05], [0, 0.02]], CHINA, x, top, 0.04, 32)
      t.pipe([[x, top, -t.D / 2 + 0.07], [x, top + 0.2, -t.D / 2 + 0.07], [x, top + 0.24, -t.D / 2 + 0.13], [x, top + 0.2, -t.D / 2 + 0.19]], 0.012, METAL, 16)
      t.can(0.026, 0.026, 0.13, ['jar', 0xf0c9d0], x + 0.24, top + 0.065, -t.D / 2 + 0.1, 14)
    }
  },
  babyTable(t) {
    const back = -t.D / 2
    t.box(t.W, t.H, 0.1, WHITE, 0, (t.z1 + t.z2) / 2, back + 0.05, 0.02)
    t.box(t.W, 0.07, t.D - 0.08, WHITE, 0, t.z1 + 0.06, 0.03, 0.03)
    t.box(t.W - 0.12, 0.02, t.D - 0.2, ['satin', 0xb9d3dc], 0, t.z1 + 0.1, 0.03, 0.01)
    t.box(0.05, 0.012, t.D - 0.16, DARK, 0.04, t.z1 + 0.115, 0.03, 0)
    t.ball(0.045, ['satin', 0x5f8fa8], 0, t.z1 + t.H * 0.76, back + 0.1).scale.z = 0.2
    t.box(0.09, 0.12, 0.012, ['satin', 0x5f8fa8], 0, t.z1 + t.H * 0.58, back + 0.103, 0.004)
  },
  handDryer(t) {
    t.box(t.W, t.H, t.D, STEEL, 0, (t.z1 + t.z2) / 2, 0, 0.045)
    t.box(t.W * 0.4, 0.02, t.D * 0.4, BLACK, 0, t.z1 + 0.004, t.D * 0.15, 0)
    t.box(t.W * 0.3, t.H * 0.12, 0.004, DARK, 0, t.z1 + t.H * 0.62, t.D / 2, 0)
  },
  mirror(t) {
    const look = t.look('frame', ['metal', 0xb08d57], 'painted')
    const mid = (t.z1 + t.z2) / 2
    t.box(t.W - 0.03, t.H - 0.03, t.D * 0.6, GLASS, 0, mid, 0, 0)
    for (const s of [-1, 1]) { t.box(t.W, 0.025, t.D, look, 0, mid + s * (t.H - 0.025) / 2, 0, 0.004); t.box(0.025, t.H, t.D, look, s * (t.W - 0.025) / 2, mid, 0, 0.004) }
  },
  toiletSign(t) {
    const mid = (t.z1 + t.z2) / 2
    const k = Math.min(t.W, t.H)
    t.box(t.W, t.H, t.D, t.look('all', ['satin', 0x26262b]), 0, mid, 0, 0.002)
    const z = t.D / 2 + 0.002
    for (const s of [-1, 1]) {
      const x = s * k * 0.22
      t.can(k * 0.075, k * 0.075, 0.004, WHITE, x, mid + k * 0.29, z, 20).rotation.x = Math.PI / 2
      if (s < 0) t.box(k * 0.2, k * 0.34, 0.004, WHITE, x, mid + k * 0.02, z, 0)
      else { const g = t.can(k * 0.05, k * 0.17, k * 0.38, WHITE, x, mid + k * 0.01, z, 3); g.scale.z = 0.01 / (k * 0.17) }
      for (const f of [-1, 1]) t.box(k * 0.06, k * 0.24, 0.004, WHITE, x + f * k * 0.05, mid - k * 0.24, z, 0)
    }
    t.box(k * 0.012, k * 0.8, 0.004, WHITE, 0, mid, z, 0)
  },
}
