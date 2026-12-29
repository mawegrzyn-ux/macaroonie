// Lamps in 3D (kinds.js, whose tools these draw with). Each glows by itself; only
// the three strongest of a picture light the room (world.js).

import { BLACK, C, METAL, WHITE, glow } from './palette.js'

const WARM = 0xffd79a
/** Light from a lamp: its glow in the air, where it lands, and what it lends the room. */
function shines(t, x, y, z, wide, power = 1) {
  t.glow(x, y, z, wide * 2.6, 0xffc27a, 0.34)
  if (t.z1 > 1.2) t.pool(x, z, 1.5, 0xffcf92, 0.06)
  t.light(x, y - 0.05, z, 0xffc88a, power, 4)
}
// Each shade's side from its rim up, [out, up] of its own width and height.
const SIDES = {
  cone: [[1, 0], [0.98, 0.04], [0.2, 0.9], [0.14, 1]],
  dome: [[1, 0], [0.98, 0.18], [0.86, 0.5], [0.58, 0.8], [0.2, 0.95], [0.12, 1]],
  bell: [[1, 0], [0.86, 0.12], [0.64, 0.4], [0.5, 0.72], [0.26, 0.92], [0.12, 1]],
}
/** One shade `wide` with its foot at `y`, on a cable up to `to`. */
function shade(t, sort, x, y, z, wide, look, to) {
  const r = wide / 2
  const high = wide * { cone: 0.62, dome: 0.55, bell: 0.85 }[sort]
  const side = SIDES[sort].map(([a, b]) => [a * r, b * high])
  t.turned(side, look, x, y, z, 32)
  // Seen from under it too: the same, a little in, the other way round, in white.
  t.turned(side.map(([a, b]) => [Math.max(0.004, a - 0.006), b - 0.004]).reverse(), WHITE, x, y, z, 32)
  t.ball(r * 0.3, glow(WARM), x, y + high * 0.32, z)
  t.can(0.02, 0.02, 0.05, METAL, x, y + high + 0.02, z, 12)
  if (to > y + high + 0.05) t.can(0.004, 0.004, to - y - high, ['satin', C.black], x, (to + y + high) / 2, z, 6)
  shines(t, x, y + high * 0.2, z, wide)
}

export const LAMPS = {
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
  /** A metal shade on a cable: a cone, a dome or a bell. */
  shadeLamp(t) {
    const look = t.look('shade', ['satin', 0x2f3236])
    shade(t, t.o.shade || 'cone', 0, t.z1, 0, t.W, look, t.z2 - 0.02)
    t.can(0.05, 0.055, 0.03, look, 0, t.z2 - 0.015, 0, 20)
  },
  lampRow(t) {
    const look = t.look('shade', ['satin', 0x2f3236])
    const n = Math.max(2, Math.round(t.W / 0.5))
    const bar = t.z2 - 0.015
    t.box(t.W, 0.025, 0.05, BLACK, 0, bar, 0, 0.004)
    for (let i = 0; i < n; i += 1) shade(t, 'dome', ((i + 0.5) / n - 0.5) * t.W, t.z1, 0, Math.min(t.D, t.W / n * 0.8), look, bar)
  },
  spotTrack(t) {
    const look = t.look('all', BLACK)
    const n = Math.max(2, Math.round(t.W / 0.6))
    t.box(t.W, 0.03, 0.035, look, 0, t.z2 - 0.015, 0, 0)
    for (let i = 0; i < n; i += 1) {
      const x = ((i + 0.5) / n - 0.5) * t.W
      const lean = (i % 2 ? -1 : 1) * 0.35
      t.can(0.007, 0.007, 0.05, look, x, t.z2 - 0.055, 0, 8)
      t.can(0.032, 0.036, 0.11, look, x, t.z2 - 0.12, 0, 18).rotation.x = lean
      t.can(0.03, 0.03, 0.004, glow(WARM), x, t.z2 - 0.12 - Math.cos(lean) * 0.056, -Math.sin(lean) * 0.056, 18).rotation.x = lean
      shines(t, x, t.z2 - 0.19, -Math.sin(lean) * 0.08, 0.1, 0.6)
    }
  },
  ceilingPanel(t) {
    t.box(t.W, t.H, t.D, WHITE, 0, (t.z1 + t.z2) / 2, 0, 0.004)
    t.box(t.W - 0.05, 0.004, t.D - 0.05, glow(0xfff4e2), 0, t.z1 - 0.001, 0, 0)
    shines(t, 0, t.z1 - 0.03, 0, Math.min(t.W, t.D) * 0.8, 1.2)
  },
  tubeLight(t) {
    t.box(t.W, t.H * 0.5, t.D, WHITE, 0, t.z2 - t.H * 0.25, 0, 0.006)
    t.box(t.W - 0.04, t.H * 0.5, t.D * 0.7, glow(0xf6f6ff), 0, t.z1 + t.H * 0.27, 0, 0.012)
    for (const x of [-0.3, 0, 0.3]) t.glow(x * t.W, t.z1, 0, 0.5, 0xe8eeff, 0.28)
    t.light(0, t.z1 - 0.05, 0, 0xf2f0ff, 1.2, 4)
  },
  /** A small shade on an arm from the wall. */
  wallLamp(t) {
    const look = t.look('shade', ['satin', 0x2f3236])
    const wall = -t.D / 2
    t.can(0.045, 0.045, 0.02, look, 0, t.z1 + t.H * 0.75, wall + 0.01, 20).rotation.x = Math.PI / 2
    t.pipe([[0, t.z1 + t.H * 0.75, wall], [0, t.z1 + t.H * 0.92, wall + t.D * 0.3], [0, t.z1 + t.H * 0.9, wall + t.D * 0.55], [0, t.z1 + t.H * 0.62, wall + t.D * 0.55]], 0.008, look)
    const wide = Math.min(t.W, t.D * 0.85)
    t.turned(SIDES.cone.map(([a, b]) => [a * wide / 2, b * t.H * 0.5]), look, 0, t.z1 + t.H * 0.12, wall + t.D * 0.55, 28)
    t.ball(wide * 0.16, glow(WARM), 0, t.z1 + t.H * 0.2, wall + t.D * 0.55)
    t.glow(0, t.z1 + t.H * 0.15, wall + t.D * 0.55, 0.7, 0xffc27a, 0.4)
    t.light(0, t.z1, wall + t.D * 0.55, 0xffc88a, 0.9, 3)
  },
  tableLamp(t) {
    const base = t.look('base', ['satin', C.brass])
    const r = Math.min(t.W, t.D) / 2
    t.can(r * 0.55, r * 0.6, 0.015, base, 0, t.z1 + 0.008, 0, 24)
    t.can(0.008, 0.008, t.H * 0.6, base, 0, t.z1 + t.H * 0.3, 0, 10)
    const lit = t.o.look?.shade == null ? glow(0xffe6bf) : t.look('shade', WHITE)
    t.can(r * 0.62, r, t.H * 0.42, lit, 0, t.z2 - t.H * 0.21, 0, 28)
    t.glow(0, t.z2 - t.H * 0.2, 0, 0.55, 0xffc27a, 0.4)
  },
  /** Bulbs on a cable that sags between its ends. */
  festoon(t) {
    const n = Math.max(3, Math.round(t.W / 0.4))
    const sag = x => t.z1 + 0.09 + (t.H - 0.09) * (2 * x / t.W) ** 2
    t.pipe(Array.from({ length: 13 }, (_, i) => { const x = (i / 12 - 0.5) * t.W; return [x, sag(x), 0] }), 0.006, BLACK, 40)
    for (let i = 0; i < n; i += 1) {
      const x = ((i + 0.5) / n - 0.5) * t.W
      t.can(0.012, 0.014, 0.035, BLACK, x, sag(x) - 0.02, 0, 10)
      t.ball(0.026, glow(0xffdf9e), x, sag(x) - 0.058, 0)
      t.glow(x, sag(x) - 0.058, 0, 0.26, 0xffc27a, 0.45)
    }
  },
}
