// What a hot kitchen cooks on, drawn like kinds.js's things with the same
// tools (toolsFor()): gas hobs, wok cookers, the hot cupboard, the microwave
// and the rice cooker. How many burners a hob or a wok cooker has comes from
// its options (checkPlan(), shared/scene/plan.js).

import { BLACK, C, DARK, FOOD, METAL, STEEL, WHITE, glow, luck } from './palette.js'

const IRON = ['iron', 0x34343a]
const WOK = ['metal', 0x3d3d44]
const FLAME = glow(0x5a9dff)
const ALIGHT = glow(0xff9a3c)
const TAU = Math.PI * 2

/** Something cooking in a pan `r` wide at height y. */
function food(t, r, x, y, z, seed, look) {
  t.can(r, r, 0.008, look, x, y, z, 24)
  for (let k = 0; k < 16; k += 1) {
    const [a, out] = [luck(k, seed) * TAU, Math.sqrt(luck(k, seed + 3)) * r * 0.86]
    t.crumb(0.012 + luck(k, seed + 5) * 0.012, ['food', FOOD[(k + seed) % FOOD.length]], x + Math.cos(a) * out, y + 0.008, z + Math.sin(a) * out)
  }
}
/** A ring of small flames. */
function flames(t, n, r, high, look, x, y, z) {
  for (let i = 0; i < n; i += 1) t.can(0.0008, 0.007, high, look, x + Math.cos(i / n * TAU) * r, y + high / 2, z + Math.sin(i / n * TAU) * r, 5)
}

/** A frying pan's handle points to the left of whoever cooks, not at them. */
const ASIDE = [0.5, 0.866]
const PANS = {
  saucepan(t, x, y, z, r, i) {
    t.turned([[0, 0], [r, 0], [r, r * 1.1], [r - 0.004, r * 1.1], [r - 0.004, 0.02], [0, 0.02]], STEEL, x, y, z)
    food(t, r - 0.006, x, y + r * 0.8, z, i, ['gloss', [C.red, C.amber, C.cream][i % 3]])
    t.pipe([[0, 0.95, 0], [0.05, 1.02, 0.02], [0.17, 1.08, 0.05]].map(([out, up, by]) => [x + (r + out) * 0.34 - by * 0.3, y + r * up, z + (r + out) * 0.94]), 0.008, BLACK)
  },
  frying(t, x, y, z, r, i) {
    t.turned([[0, 0], [r * 0.82, 0], [r, 0.045], [r - 0.004, 0.045], [r * 0.8, 0.006], [0, 0.006]], IRON, x, y, z)
    food(t, r * 0.8, x, y + 0.01, z, i, ['satin', 0x5a3a20])
    t.pipe([[0, 0.04], [0.07, 0.06], [0.2, 0.075]].map(([out, up]) => [x - ASIDE[0] * (r + out), y + up, z + ASIDE[1] * (r + out)]), 0.009, BLACK)
  },
  stock(t, x, y, z, r) {
    const h = r * 1.55
    t.turned([[0, 0], [r, 0], [r, h], [r + 0.006, h + 0.004], [r - 0.004, h + 0.004], [r - 0.004, h - 0.05], [0, h - 0.05]], STEEL, x, y, z)
    t.can(r - 0.006, r - 0.006, 0.004, ['gloss', 0xc98f45], x, y + h - 0.045, z, 28)
    for (const s of [-1, 1]) t.pipe([[x + s * r, y + h * 0.78, z - 0.035], [x + s * (r + 0.03), y + h * 0.8, z - 0.03], [x + s * (r + 0.03), y + h * 0.8, z + 0.03], [x + s * r, y + h * 0.78, z + 0.035]], 0.005, METAL, 10)
  },
}

/** The low wall at the back, and what it stands on: short legs with the floor seen under it. */
function stand(t, low) {
  for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.022, 0.016, low, METAL, x * (t.W / 2 - 0.05), t.z1 + low / 2, z * (t.D / 2 - 0.06), 10)
}

export const COOKING = {
  gasHob(t) {
    const n = Math.min(6, Math.max(2, t.o.burners || 4))
    const across = Math.ceil(n / 2)
    const top = t.z2 - 0.045 // the tray: the pans stand at the plan's height
    const oven = t.H > 0.6
    const base = t.z1 + (oven ? 0.12 : 0)
    if (oven) stand(t, 0.12)
    t.box(t.W - 0.004, top - base, t.D - 0.05, STEEL, 0, (base + top) / 2, -0.02, 0.008)
    t.box(t.W, 0.012, t.D, ['steel', 0x8f959b], 0, top + 0.002, 0, 0.004)
    t.box(t.W, 0.16, 0.022, STEEL, 0, t.z2 + 0.05, -t.D / 2 + 0.011, 0.004)
    const front = t.D / 2 - 0.045
    const panel = Math.min(0.13, (top - base) * 0.6)
    t.box(t.W - 0.01, panel, 0.03, ['steel', 0xcfd4d8], 0, top - panel / 2 - 0.004, front + 0.012, 0.006)
    for (let i = 0; i < n; i += 1) t.knob(0.021, -t.W / 2 + (i + 0.5) * t.W / n, top - panel / 2, front + 0.027, 0.6 + luck(i, 4) * 2)
    if (oven) {
      const doors = t.W > 1 ? 2 : 1
      const [w, high] = [t.W / doors, top - panel - base - 0.05]
      for (let i = 0; i < doors; i += 1) {
        const x = -t.W / 2 + (i + 0.5) * w
        t.box(w - 0.03, high, 0.026, STEEL, x, base + 0.025 + high / 2, front + 0.012, 0.008)
        t.box(w * 0.62, high * 0.42, 0.006, ['gloss', 0x17171b], x, base + high * 0.48, front + 0.026, 0)
        const y = base + high - 0.02
        t.pipe([[x - w * 0.36, y, front + 0.02], [x - w * 0.35, y, front + 0.062], [x + w * 0.35, y, front + 0.062], [x + w * 0.36, y, front + 0.02]], 0.009, METAL, 20)
      }
    }
    // Two rows of burners, each under a square of iron bars.
    const [cw, cd] = [(t.W - 0.03) / across, (t.D - 0.09) / 2]
    const [put, r] = [['frying', null, 'saucepan', null, 'stock', 'frying'], Math.min(cw, cd) / 2]
    for (let i = 0; i < n; i += 1) {
      const [x, z] = [(Math.floor(i / 2) - (across - 1) / 2) * cw, (i % 2 ? -0.5 : 0.5) * cd + 0.012]
      const y = top + 0.008
      t.box(cw - 0.016, 0.004, cd - 0.016, ['satin', 0x33343a], x, y, z, 0)
      t.can(0.05, 0.058, 0.016, METAL, x, y + 0.008, z, 20)
      t.can(0.036, 0.04, 0.01, ['satin', C.brass], x, y + 0.02, z, 20)
      const bar = (w, d, dx, dz) => t.box(w, 0.012, d, IRON, x + dx, t.z2 - 0.006, z + dz, 0)
      for (const s of [-1, 1]) {
        bar(cw - 0.03, 0.013, 0, s * (cd / 2 - 0.02))
        bar(0.013, cd - 0.03, s * (cw / 2 - 0.02), 0)
        bar(cw / 2 - 0.06, 0.011, s * (cw / 4 + 0.012), 0)
        bar(0.011, cd / 2 - 0.06, 0, s * (cd / 4 + 0.012))
      }
      const pan = put[i % put.length]
      if (!pan) continue
      // On the front row, before whoever cooks: a pan with a handle is taken by it.
      const inHand = z > 0 && (pan === 'frying' || pan === 'saucepan')
      const wide = pan === 'stock' ? r * 0.72 : r * 0.78
      flames(t, 16, 0.052, 0.022, FLAME, x, y + 0.01, z)
      t.air('flame', x, y + 0.016, z, { n: 18, ring: 0.058, high: 0.03, size: 0.026, pace: 2.4, colour: 0x6fb2ff, power: 0.7 })
      t.glow(x, y + 0.02, z, 0.42, 0x3f86ff, 0.34, 1)
      if (inHand) t.tool('pan', pan === 'frying' ? [x - ASIDE[0] * (wide + 0.16), t.z2 + 0.072, z + ASIDE[1] * (wide + 0.16)] : [x + wide * 0.38, t.z2 + wide * 1.06, z + wide * 1.06 + 0.1], () => PANS[pan](t, x, t.z2, z, wide, i), { middle: [x, t.z2 + (pan === 'frying' ? 0.03 : wide * 0.86), z], r: wide, moves: true })
      else if (z > 0) t.tool('pan', [x, t.z2, z], () => PANS[pan](t, x, t.z2, z, wide, i), { middle: [x, t.z2 + wide * 1.42, z], r: wide * 0.9 })
      else PANS[pan](t, x, t.z2, z, wide, i)
      if (pan === 'frying') {
        t.steam(x, t.z2 + 0.03, z, wide * 0.6, 0.42, 0.17, 7)
        t.air('spark', x, t.z2 + 0.03, z, { n: 5, wide: wide * 0.6, high: 0.11, size: 0.008, pace: 1.5, colour: 0xffe2b0, power: 0.7 })
      } else t.steam(x, t.z2 + wide * (pan === 'stock' ? 1.5 : 0.85), z, wide * 0.55, pan === 'stock' ? 0.75 : 0.55, 0.3, 10)
    }
  },

  wokCooker(t) {
    const front = Math.min(3, Math.max(1, t.o.front || 1))
    const back = Math.min(3, Math.max(0, t.o.back || 0))
    const low = Math.min(0.14, t.H * 0.2)
    if (t.z1 < 0.1) stand(t, low)
    const base = t.z1 + low
    const f = t.D / 2 - 0.05
    t.box(t.W, t.z2 - base, t.D - 0.1, STEEL, 0, (base + t.z2) / 2, 0, 0.012)
    // The top with its rolled front edge, a gutter for the water, and the high back with the taps.
    t.box(t.W, 0.05, t.D, ['steel', 0xf0f2f4], 0, t.z2 - 0.025, 0, 0.018)
    t.box(t.W - 0.06, 0.006, 0.045, DARK, 0, t.z2 + 0.001, t.D / 2 - 0.05, 0)
    t.box(t.W, 0.38, 0.05, STEEL, 0, t.z2 + 0.19, -t.D / 2 + 0.025, 0.01)
    t.box(t.W, 0.03, 0.12, STEEL, 0, t.z2 + 0.385, -t.D / 2 + 0.06, 0.008)
    const rear = back ? t.D * 0.34 : 0
    const deep = t.D - rear - 0.17 // from the gutter back to the rear burners or the high back
    const wide = t.W / front
    const r = Math.min(0.24, wide * 0.42, deep * 0.46)
    const at = t.D / 2 - 0.08 - deep / 2
    for (let i = 0; i < front; i += 1) {
      const x = -t.W / 2 + (i + 0.5) * wide
      const y = t.z2
      // The iron collar the wok sits in, open at the front, with the fire inside.
      t.turned([[r * 0.98, 0], [r * 0.9, 0.055], [r * 0.8, 0.055], [r * 0.72, 0.004]], IRON, x, y, at)
      t.can(r * 0.74, r * 0.74, 0.004, glow(0xb8481a), x, y + 0.004, at, 28)
      flames(t, 22, r * 0.84, 0.04, i % 2 ? FLAME : ALIGHT, x, y + 0.05, at)
      // The fire licks up round it, and now and then a spark flies.
      t.air('flame', x, y + 0.045, at, { n: 30, ring: r * 0.93, high: 0.17, size: 0.085, pace: 2.1, colour: 0xffc765, power: 0.62 })
      t.air('flame', x, y + 0.03, at, { n: 20, ring: r * 0.86, high: 0.05, size: 0.045, pace: 2.6, colour: 0x5f9dff, power: 0.6 })
      t.air('spark', x, y + 0.1, at, { n: 9, wide: r, high: 0.55, size: 0.011, pace: 0.9, colour: 0xffb458, power: 1 })
      t.glow(x, y + 0.08, at, 1.5, 0xff7a22, 0.34, 1)
      t.steam(x, y + r * 0.55, at, r * 0.6, 0.95, 0.24, 12)
      const [deepest, edge] = [y + 0.018, y + 0.018 + r * 0.52]
      const side = Array.from({ length: 9 }, (_, k) => { const a = k / 8 * 1.15; return [Math.sin(a) / Math.sin(1.15) * r * 1.04, (1 - Math.cos(a)) / (1 - Math.cos(1.15)) * r * 0.52] })
      t.tool('wok', [x, edge + 0.04, at + r + 0.13], () => {
        t.turned([...side, ...side.map(([a, b]) => [Math.max(0, a - 0.004), b + 0.003]).reverse()], WOK, x, deepest, at, 36)
        food(t, r * 0.66, x, deepest + r * 0.16, at, i + 1, ['gloss', [0x8a4a1c, 0xb5641f, 0x6d7f2c][i % 3]])
        for (let k = 0; k < 14; k += 1) t.box(0.05 + luck(k, i) * 0.03, 0.008, 0.014, ['food', [0x5f8f36, 0xd8582c, 0xe8d6a0][k % 3]], x + (luck(k, i + 2) - 0.5) * r, deepest + r * 0.2 + luck(k, 8) * 0.012, at + (luck(k, i + 4) - 0.5) * r, 0).rotation.y = luck(k, i + 6) * 3
        t.pipe([[x, edge - 0.012, at + r * 0.98], [x, edge + 0.02, at + r + 0.05], [x, edge + 0.05, at + r + 0.17]], 0.013, ['wood', 0xb98a5a])
      }, { middle: [x, deepest + r * 0.2, at], r, moves: true })
      // The swing tap behind it.
      const [tx, tz] = [x + (back ? wide * 0.06 : wide * 0.3), -t.D / 2 + 0.05]
      t.pipe([[tx, y + 0.3, tz], [tx, y + 0.36, tz + 0.06], [tx - wide * 0.05, y + 0.36, tz + 0.18], [tx - wide * 0.08, y + 0.3, tz + 0.24]], 0.01, METAL, 18)
      t.can(0.02, 0.02, 0.03, METAL, tx, y + 0.29, tz, 12)
      // Its gas on the front, and the lever for the knee.
      t.knob(0.026, x - 0.09, t.z2 - 0.13, f, 0.8 + i)
      t.knob(0.018, x + 0.02, t.z2 - 0.13, f, 2)
      t.box(0.03, 0.2, 0.012, METAL, x + 0.16, t.z2 - 0.24, f + 0.03, 0.004)
    }
    for (let i = 0; i < back; i += 1) {
      const small = Math.min(0.15, t.W / back * 0.36, rear * 0.42)
      const [x, z] = [(i + 0.5 - back / 2) * wide, -t.D / 2 + 0.06 + rear / 2]
      t.turned([[small, 0], [small * 0.9, 0.04], [small * 0.76, 0.04], [small * 0.7, 0.004]], IRON, x, t.z2, z)
      flames(t, 16, small * 0.7, 0.03, FLAME, x, t.z2 + 0.012, z)
      PANS.stock(t, x, t.z2 + 0.042, z, small * 0.94)
      t.glow(x, t.z2 + 0.03, z, 0.5, 0x3f86ff, 0.3, 1)
      t.steam(x, t.z2 + small * 1.5, z, small * 0.5, 0.7, 0.28, 9)
    }
    // A plain steel shelf's worth of doors under it, one a wok.
    const high = t.z2 - 0.34 - base
    if (high > 0.12) for (let i = 0; i < front; i += 1) t.box(wide - 0.03, high, 0.014, ['steel', 0xcfd4d8], -t.W / 2 + (i + 0.5) * wide, base + 0.02 + high / 2, f + 0.004, 0.005)
    t.light(0, t.z2 + 0.35, 0.1, 0xff8a3a, 0.9, 1.8)
  },

  hotCupboard(t) {
    const foot = Math.min(0.08, t.H * 0.12)
    stand(t, foot)
    const [base, f] = [t.z1 + foot, t.D / 2 - 0.02]
    t.box(t.W, t.z2 - base, t.D - 0.04, STEEL, 0, (base + t.z2) / 2, -0.02, 0.012)
    t.box(t.W + 0.006, 0.03, t.D, ['steel', 0xf0f2f4], 0, t.z2 - 0.015, 0, 0.01)
    const panel = Math.min(0.11, t.H * 0.16)
    const y = t.z2 - 0.035 - panel / 2
    t.box(t.W - 0.02, panel, 0.014, BLACK, 0, y, f + 0.004, 0.004)
    t.knob(panel * 0.24, -t.W / 2 + 0.09, y, f + 0.011, 2.2)
    t.box(0.09, panel * 0.42, 0.004, glow(0xff7a2a), t.W / 2 - 0.1, y, f + 0.013, 0)
    t.can(0.007, 0.007, 0.006, glow(0xff3b2a), t.W / 2 - 0.17, y, f + 0.013, 10).rotation.x = Math.PI / 2
    const doors = Math.max(1, Math.round(t.W / 0.6))
    const [w, high] = [(t.W - 0.02) / doors, t.z2 - 0.05 - panel - base - 0.02]
    for (let i = 0; i < doors; i += 1) {
      const x = -t.W / 2 + 0.01 + (i + 0.5) * w
      t.box(w - 0.012, high, 0.024, STEEL, x, base + 0.012 + high / 2, f + 0.01, 0.008)
      // A window on to warm plates.
      t.glow(x, base + high * 0.54, f + 0.04, 0.75, 0xff9a40, 0.26)
      t.box(w * 0.66, high * 0.62, 0.006, glow(0x8a4414), x, base + high * 0.54, f + 0.021, 0)
      for (const [k, up] of [[0, 0.28], [1, 0.5], [2, 0.72]]) {
        t.box(w * 0.66, 0.006, 0.008, METAL, x, base + high * up, f + 0.024, 0)
        for (let q = 0; q < 4; q += 1) t.box(w * (0.44 - 0.06 * (k % 2)), 0.008, 0.006, glow(0xf0c890), x, base + high * up + 0.012 + q * 0.014, f + 0.025, 0)
      }
      const hx = x + (doors > 1 && i % 2 ? -1 : 1) * (w * 0.42)
      t.pipe([[hx, base + high * 0.36, f + 0.02], [hx, base + high * 0.38, f + 0.055], [hx, base + high * 0.72, f + 0.055], [hx, base + high * 0.74, f + 0.02]], 0.008, METAL, 16)
    }
    // Clean plates on top.
    if (t.z2 < 1.3) for (let i = 0; i < Math.min(4, Math.floor(t.W / 0.28)); i += 1) {
      const x = (i + 0.5) * 0.28 - Math.min(4, Math.floor(t.W / 0.28)) * 0.14
      for (let k = 0; k < 7; k += 1) t.turned([[0, 0], [0.07, 0], [0.115, 0.012], [0.112, 0.015], [0.068, 0.005], [0, 0.005]], ['gloss', 0xf2eee6], x, t.z2 + k * 0.008, -0.04, 28)
    }
  },

  microwave(t) {
    const f = t.D / 2 - 0.02
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.016, 0.016, 0.015, DARK, x * (t.W / 2 - 0.05), t.z1 + 0.008, z * (t.D / 2 - 0.06), 10)
    const [y1, mid] = [t.z1 + 0.014, (t.z1 + 0.014 + t.z2) / 2]
    const high = t.z2 - y1
    t.box(t.W, high, t.D - 0.03, STEEL, 0, mid, -0.015, 0.012)
    const side = Math.min(0.13, t.W * 0.26)
    const door = t.W - side - 0.02
    const x = -t.W / 2 + 0.01 + door / 2
    t.box(door, high - 0.024, 0.022, ['steel', 0xcfd4d8], x, mid, f + 0.004, 0.006)
    t.box(door - 0.08, high - 0.09, 0.006, ['gloss', 0x141417], x - 0.012, mid, f + 0.014, 0)
    // The light inside, through the window, and a plate turning.
    t.box(door - 0.13, high - 0.14, 0.004, glow(0x6b4a26), x - 0.012, mid, f + 0.0165, 0)
    t.glow(x, mid, f + 0.03, 0.4, 0xffb45e, 0.24)
    t.box(door * 0.42, 0.012, 0.004, glow(0xe8d3ab), x - 0.012, y1 + high * 0.32, f + 0.019, 0)
    t.box(door * 0.26, 0.03, 0.004, glow(0xb9672c), x - 0.012, y1 + high * 0.39, f + 0.019, 0)
    t.pipe([[x + door / 2 - 0.02, y1 + 0.05, f + 0.014], [x + door / 2 - 0.02, y1 + 0.06, f + 0.045], [x + door / 2 - 0.02, t.z2 - 0.05, f + 0.045], [x + door / 2 - 0.02, t.z2 - 0.04, f + 0.014]], 0.008, METAL, 16)
    const px = t.W / 2 - 0.008 - side / 2
    t.box(side - 0.008, high - 0.024, 0.02, BLACK, px, mid, f + 0.003, 0.004)
    t.box(side * 0.68, 0.032, 0.004, glow(0x46d08a), px, t.z2 - 0.05, f + 0.015, 0)
    for (let i = 0; i < 9; i += 1) t.box(side * 0.18, 0.016, 0.004, ['satin', 0x7c8086], px + (i % 3 - 1) * side * 0.25, t.z2 - 0.1 - Math.floor(i / 3) * 0.028, f + 0.015, 0)
    t.knob(0.018, px, y1 + 0.05, f + 0.013, 0.7)
  },

  riceCooker(t) {
    const r = Math.min((t.W - 0.08) / 2, t.D / 2 - 0.01)
    const [y, h] = [t.z1, t.H]
    const body = h * 0.7
    t.can(r * 0.94, r * 0.9, 0.03, DARK, 0, y + 0.015, 0, 36)
    t.turned([[r * 0.96, 0.028], [r, 0.05], [r, body - 0.02], [r * 1.02, body - 0.012], [r * 1.02, body], [r * 0.9, body]], STEEL, 0, y, 0, 44)
    // The lid with its knob, and steam's little hole.
    t.turned([[r * 0.99, body], [r * 0.99, body + 0.012], [r * 0.9, body + h * 0.09], [r * 0.6, body + h * 0.17], [r * 0.2, body + h * 0.2], [0, body + h * 0.2]], ['steel', 0xf4f6f7], 0, y, 0, 44)
    t.turned([[0.012, 0], [0.012, h * 0.03], [0.034, h * 0.04], [0.034, h * 0.085], [0, h * 0.1]], BLACK, 0, y + body + h * 0.19, 0, 20)
    t.can(0.01, 0.01, 0.006, DARK, r * 0.5, y + body + h * 0.185, 0, 10)
    t.steam(r * 0.5, y + body + h * 0.19, 0, 0.008, 0.5, 0.34, 9)
    for (const s of [-1, 1]) {
      t.box(0.05, 0.026, 0.13, BLACK, s * (r + 0.02), y + body * 0.86, 0, 0.01)
    }
    // Cook and keep warm: the plate on the front with its switch and two lights.
    t.box(r * 0.62, body * 0.42, 0.03, BLACK, 0, y + body * 0.36, r - 0.002, 0.008)
    t.box(0.045, 0.022, 0.022, WHITE, 0, y + body * 0.27, r + 0.02, 0.004)
    t.can(0.008, 0.008, 0.006, glow(0xff4a2a), -r * 0.16, y + body * 0.47, r + 0.014, 10).rotation.x = Math.PI / 2
    t.can(0.008, 0.008, 0.006, glow(0xffb53a), r * 0.16, y + body * 0.47, r + 0.014, 10).rotation.x = Math.PI / 2
  },
}
