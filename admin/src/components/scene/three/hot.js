// The rest of a hot kitchen in 3D (kinds.js, whose tools these draw with; hobs,
// woks and what stands on them are cooking.js): grills, ovens, boilers.

import { BLACK, C, DARK, FOOD, METAL, STEEL, WHITE, glow, luck } from './palette.js'

const IRON = ['iron', 0x34343a]
const EMBER = 0xff6a24
const STONE = ['matte', 0xb9a48c]
const PALE = ['steel', 0xf0f2f4]

/** Four short legs, and how high what stands on them begins. */
export function legs(t, high = Math.min(0.12, t.H * 0.15)) {
  for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.022, 0.016, high, METAL, x * (t.W / 2 - 0.05), t.z1 + high / 2, z * (t.D / 2 - 0.06), 10)
  return t.z1 + high
}
/** A box of steel from one height to another, as deep as the thing less `back` at its front. */
export const shell = (t, y1, y2, look = STEEL, front = 0) => t.box(t.W, y2 - y1, t.D - front, look, 0, (y1 + y2) / 2, -front / 2, 0.012)
/** A handle along a door's top, or down its side. */
export const bar = (t, x, y, z, long, up) => t.pipe(up ? [[x, y - long / 2, z], [x, y - long / 2 + 0.01, z + 0.04], [x, y + long / 2 - 0.01, z + 0.04], [x, y + long / 2, z]] : [[x - long / 2, y, z], [x - long / 2 + 0.01, y, z + 0.04], [x + long / 2 - 0.01, y, z + 0.04], [x + long / 2, y, z]], 0.009, METAL, 16)
/** An oven's door with a window on to the light inside. */
function ovenDoor(t, x, y1, y2, w, z, light = 0x7a4a1e) {
  t.box(w, y2 - y1, 0.03, STEEL, x, (y1 + y2) / 2, z, 0.008)
  t.box(w * 0.72, (y2 - y1) * 0.56, 0.006, ['gloss', 0x141417], x, (y1 + y2) / 2 - (y2 - y1) * 0.04, z + 0.016, 0)
  t.box(w * 0.66, (y2 - y1) * 0.46, 0.004, glow(light), x, (y1 + y2) / 2 - (y2 - y1) * 0.04, z + 0.019, 0)
  bar(t, x, y2 - 0.035, z + 0.014, w * 0.8)
}
const knobs = (t, n, y, z, w = t.W, r = 0.02) => { for (let i = 0; i < n; i += 1) t.knob(r, ((i + 0.5) / n - 0.5) * w * 0.8, y, z, 0.5 + luck(i, 3) * 2) }
/** Meat, buns and vegetables lying about on something hot. */
function onTop(t, w, d, y, z, n, seed = 1) {
  for (let k = 0; k < n; k += 1) {
    const [x, at] = [(luck(k, seed) - 0.5) * w, z + (luck(k, seed + 2) - 0.5) * d]
    if (k % 3 === 0) t.can(0.045, 0.05, 0.02, ['food', 0x5a3018], x, y + 0.01, at, 16)
    else if (k % 3 === 1) t.box(0.11, 0.022, 0.05, ['food', [0x8a4526, 0xc98a4a][k % 2]], x, y + 0.011, at, 0.008).rotation.y = luck(k, 9) * 3
    else for (let i = 0; i < 4; i += 1) t.crumb(0.014, ['food', FOOD[(k + i) % FOOD.length]], x + (luck(i, k) - 0.5) * 0.07, y + 0.01, at + (luck(i, k + 5) - 0.5) * 0.07)
  }
}
/** A round pizza. */
function pizza(t, r, x, y, z, seed = 0) {
  t.can(r, r, 0.014, ['food', 0xd9a45c], x, y + 0.007, z, 28)
  t.can(r * 0.88, r * 0.88, 0.004, ['food', 0xc4502a], x, y + 0.015, z, 28)
  for (let i = 0; i < 16; i += 1) { const a = luck(i, seed) * 6.28; const o = Math.sqrt(luck(i, seed + 4)) * r * 0.78; t.can(0.018, 0.018, 0.004, ['food', [0xf2dfa8, 0xf2dfa8, 0x8f1f18, 0x4f7a33][i % 4]], x + Math.cos(a) * o, y + 0.018, z + Math.sin(a) * o, 10) }
}
const hot = (t, x, y, z, size, power = 0.36) => t.glow(x, y, z, size, EMBER, power, 1)

export const HOT = {
  convectionOven(t) {
    const base = legs(t, 0.05)
    const side = Math.min(0.15, t.W * 0.2)
    shell(t, base, t.z2, STEEL, 0.04)
    const f = t.D / 2 - 0.03
    ovenDoor(t, -side / 2, base + 0.02, t.z2 - 0.02, t.W - side - 0.02, f)
    t.box(side - 0.02, t.z2 - base - 0.04, 0.03, BLACK, t.W / 2 - side / 2, (base + t.z2) / 2, f, 0.004)
    for (let i = 0; i < 3; i += 1) t.knob(0.022, t.W / 2 - side / 2, t.z2 - 0.12 - i * (t.H - 0.2) / 3, f + 0.017, i)
    t.glow(-side / 2, (base + t.z2) / 2, f + 0.05, 0.7, 0xffa04a, 0.22)
  },
  /** A flat plate to fry on. */
  griddle(t) {
    const base = legs(t, 0.05)
    shell(t, base, t.z2 - 0.02, STEEL, 0.02)
    t.box(t.W - 0.02, 0.025, t.D - 0.1, IRON, 0, t.z2 - 0.012, -0.02, 0.004)
    t.box(t.W, 0.09, 0.015, STEEL, 0, t.z2 + 0.03, -t.D / 2 + 0.01, 0)
    for (const s of [-1, 1]) t.box(0.015, 0.09, t.D * 0.8, STEEL, s * (t.W / 2 - 0.008), t.z2 + 0.03, -t.D * 0.1, 0)
    t.box(t.W - 0.04, 0.02, 0.05, DARK, 0, t.z2 - 0.014, t.D / 2 - 0.05, 0)
    knobs(t, Math.max(2, Math.round(t.W / 0.35)), (base + t.z2) / 2 - 0.02, t.D / 2 - 0.01)
    onTop(t, t.W - 0.2, t.D * 0.5, t.z2, -t.D * 0.06, Math.round(t.W * 14))
    t.steam(0, t.z2 + 0.03, 0, t.W * 0.3, 0.5, 0.24, 12)
  },
  /** Bars over glowing coals. */
  chargrill(t) {
    const base = t.z1 < 0.1 ? legs(t) : t.z1
    shell(t, base, t.z2 - 0.06)
    const n = Math.max(1, Math.round(t.W / 0.6))
    for (let i = 0; i < n; i += 1) t.box(t.W / n - 0.03, (t.z2 - base) * 0.6, 0.02, STEEL, ((i + 0.5) / n - 0.5) * t.W, base + (t.z2 - base) * 0.36, t.D / 2, 0.006)
    knobs(t, n * 2, t.z2 - 0.12, t.D / 2 + 0.004)
    t.box(t.W, 0.06, t.D, DARK, 0, t.z2 - 0.05, 0, 0.004)
    t.box(t.W - 0.1, 0.004, t.D - 0.12, glow(0x8a2408), 0, t.z2 - 0.018, 0, 0)
    for (let i = 0; i < t.W * 90; i += 1) t.crumb(0.022 + luck(i, 2) * 0.014, luck(i, 5) > 0.45 ? glow([0xff5a1c, 0xd93a10, 0xff8a34][i % 3]) : ['matte', 0x2a2523], (luck(i, 1) - 0.5) * (t.W - 0.12), t.z2 - 0.012, (luck(i, 3) - 0.5) * (t.D - 0.14))
    for (let x = -t.W / 2 + 0.03; x < t.W / 2 - 0.02; x += 0.05) t.box(0.012, 0.012, t.D - 0.06, IRON, x, t.z2 + 0.012, 0, 0)
    for (const s of [-1, 1]) t.box(t.W, 0.04, 0.02, STEEL, 0, t.z2 + 0.005, s * (t.D / 2 - 0.01), 0)
    onTop(t, t.W - 0.22, t.D - 0.26, t.z2 + 0.018, 0, Math.round(t.W * 12), 4)
    t.air('flame', 0, t.z2 - 0.01, 0, { n: 26, over: [t.W - 0.2, t.D - 0.25], high: 0.12, size: 0.05, pace: 1.7, colour: 0xff9a40, power: 0.5 })
    t.air('spark', 0, t.z2 + 0.03, 0, { n: 8, wide: t.W * 0.35, high: 0.5, size: 0.01, pace: 0.8, colour: 0xffb458, power: 1 })
    t.steam(0, t.z2 + 0.05, 0, t.W * 0.3, 0.8, 0.26, 12)
    hot(t, 0, t.z2, 0, t.W * 1.5)
    t.light(0, t.z2 + 0.3, 0.1, 0xff7a30, 0.9, 1.8)
  },
  contactGrill(t) {
    const base = legs(t, 0.03)
    t.box(t.W, t.H * 0.38, t.D, STEEL, 0, base + t.H * 0.19, 0, 0.012)
    const n = Math.max(1, Math.round(t.W / 0.3))
    for (let i = 0; i < n; i += 1) {
      const [w, x] = [t.W / n - 0.03, ((i + 0.5) / n - 0.5) * t.W]
      t.box(w, 0.02, t.D * 0.7, IRON, x, base + t.H * 0.4, -0.02, 0.003)
      t.box(w, t.H * 0.24, t.D * 0.72, STEEL, x, base + t.H * 0.68, -t.D * 0.05, 0.02).rotation.x = -0.16
      t.box(w * 0.92, 0.015, t.D * 0.68, IRON, x, base + t.H * 0.55, -t.D * 0.03, 0.003).rotation.x = -0.16
      bar(t, x, base + t.H * 0.72, t.D * 0.34, w * 0.7)
      t.box(w * 0.6, 0.03, 0.12, ['food', 0xd6a25c], x, base + t.H * 0.47, t.D * 0.16, 0.01)
      t.knob(0.018, x, base + t.H * 0.2, t.D / 2, 1)
    }
  },
  /** Heat from above, a shelf under it. */
  salamander(t) {
    t.box(t.W, t.H * 0.36, t.D, STEEL, 0, t.z2 - t.H * 0.18, 0, 0.012)
    t.box(0.03, t.H * 0.64, t.D * 0.9, STEEL, -t.W / 2 + 0.015, t.z1 + t.H * 0.32, 0, 0)
    t.box(0.03, t.H * 0.64, t.D * 0.9, STEEL, t.W / 2 - 0.015, t.z1 + t.H * 0.32, 0, 0)
    t.box(t.W, t.H * 0.7, 0.02, STEEL, 0, t.z1 + t.H * 0.35, -t.D / 2 + 0.01, 0)
    t.box(t.W, 0.03, t.D, STEEL, 0, t.z1 + 0.015, 0, 0.006)
    for (let i = 0; i < 4; i += 1) t.box(t.W - 0.1, 0.012, 0.014, glow(EMBER), 0, t.z2 - t.H * 0.37, (i - 1.5) * t.D * 0.2, 0)
    for (let x = -t.W / 2 + 0.05; x < t.W / 2 - 0.04; x += 0.03) t.box(0.006, 0.006, t.D * 0.8, METAL, x, t.z1 + t.H * 0.3, 0.02, 0)
    onTop(t, t.W * 0.6, t.D * 0.4, t.z1 + t.H * 0.31, 0, 5, 7)
    bar(t, 0, t.z1 + t.H * 0.3, t.D * 0.42, t.W * 0.4)
    knobs(t, 2, t.z2 - t.H * 0.18, t.D / 2)
    hot(t, 0, t.z2 - t.H * 0.42, t.D * 0.2, t.W, 0.3)
  },
  /** A deck oven for pizza, one deck on another, on a stand. */
  pizzaOven(t) {
    const n = Math.min(3, Math.max(1, t.o.decks || 2))
    const high = Math.min(0.42, (t.H * 0.62) / n)
    const base = t.z2 - n * high
    if (base > t.z1 + 0.1) {
      for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(0.045, base - t.z1, 0.045, BLACK, x * (t.W / 2 - 0.05), (base + t.z1) / 2, z * (t.D / 2 - 0.07), 0)
      t.box(t.W - 0.1, 0.02, t.D - 0.14, STEEL, 0, t.z1 + 0.22, 0, 0)
    }
    const side = Math.min(0.26, t.W * 0.2)
    const f = t.D / 2 - 0.03
    for (let i = 0; i < n; i += 1) {
      const y = base + i * high
      t.box(t.W, high - 0.012, t.D - 0.04, STEEL, 0, y + high / 2, -0.02, 0.01)
      t.box(t.W - side - 0.04, high * 0.62, 0.03, ['steel', 0xcfd4d8], -side / 2, y + high * 0.46, f, 0.006)
      t.box(t.W - side - 0.24, high * 0.34, 0.006, glow(0x9a5a22), -side / 2, y + high * 0.46, f + 0.017, 0)
      pizza(t, Math.min(0.15, high * 0.42), -side / 2 - t.W * 0.17, y + high * 0.35, f - 0.16, i)
      bar(t, -side / 2, y + high * 0.72, f + 0.014, t.W - side - 0.2)
      t.box(side - 0.02, high * 0.8, 0.02, BLACK, t.W / 2 - side / 2, y + high / 2, f, 0.004)
      for (const s of [-1, 1]) t.knob(0.02, t.W / 2 - side / 2 + s * side * 0.22, y + high * 0.36, f + 0.012, 1 + s)
      t.box(side * 0.5, high * 0.14, 0.004, glow(0xff5a3a), t.W / 2 - side / 2, y + high * 0.68, f + 0.012, 0)
      t.glow(-side / 2, y + high * 0.46, f + 0.06, t.W * 0.55, 0xff9a40, 0.24)
    }
  },
  /** Pizzas go through it on a belt. */
  conveyorOven(t) {
    const low = t.z1 + t.H * 0.42
    const [w, belt] = [t.W * 0.62, low + (t.z2 - low) * 0.4]
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(0.05, low - t.z1, 0.05, STEEL, x * w * 0.44, (low + t.z1) / 2, z * (t.D / 2 - 0.1), 0)
    t.box(w, t.z2 - low, t.D, STEEL, 0, (low + t.z2) / 2, 0, 0.015)
    for (const s of [-1, 1]) t.box(0.012, 0.12, t.D * 0.7, ['matte', 0x141416], s * (w / 2 + 0.001), belt + 0.05, 0, 0)
    t.box(t.W, 0.03, t.D * 0.66, ['wire', 0xa9afb5], 0, belt - 0.02, 0, 0)
    for (const s of [-1, 1]) t.box(t.W, 0.05, 0.02, STEEL, 0, belt - 0.03, s * t.D * 0.34, 0)
    for (const s of [-1, 1]) pizza(t, Math.min(0.16, t.D * 0.16), s * (t.W / 2 - 0.19), belt, 0, s + 2)
    t.box(w * 0.5, (t.z2 - low) * 0.36, 0.012, ['gloss', 0x141417], -w * 0.12, belt + 0.06, t.D / 2, 0)
    t.box(w * 0.44, (t.z2 - low) * 0.26, 0.006, glow(0x8a4c1c), -w * 0.12, belt + 0.06, t.D / 2 + 0.006, 0)
    t.box(w * 0.22, 0.14, 0.012, BLACK, w * 0.33, t.z2 - 0.16, t.D / 2, 0)
    t.box(w * 0.14, 0.04, 0.004, glow(0x5fd08c), w * 0.33, t.z2 - 0.13, t.D / 2 + 0.008, 0)
    t.glow(0, belt + 0.06, t.D / 2 + 0.05, w * 0.7, 0xff9a40, 0.24)
  },
  /** A dome of brick with a wood fire in it. */
  domeOven(t) {
    const r = Math.min(t.W, t.D) / 2
    const base = t.z1 + t.H * 0.45
    const shape = t.look('dome', ['matte', 0xb5482f])
    t.can(r * 0.98, r, base - t.z1, ['matte', 0x8d8378], 0, (base + t.z1) / 2, 0, 40)
    t.can(r * 1.0, r * 1.0, 0.06, STONE, 0, base, 0, 40)
    const dome = Array.from({ length: 11 }, (_, i) => { const a = i / 10 * Math.PI / 2; return [Math.cos(a) * r * 0.94, Math.sin(a) * (t.z2 - base) * 0.72] })
    t.turned(dome, shape, 0, base + 0.03, 0, 44)
    t.can(0.1, 0.11, t.z2 - base - (t.z2 - base) * 0.66, METAL, 0, t.z2 - (t.z2 - base) * 0.17, -r * 0.3, 20)
    // Its mouth: an arch of stone round the dark, the fire inside.
    const [w, h, z] = [r * 0.62, (t.z2 - base) * 0.34, r * 0.8]
    t.box(w + 0.16, h * 0.6, 0.3, STONE, 0, base + 0.03 + h * 0.3, z, 0.01)
    t.can(w / 2 + 0.08, w / 2 + 0.08, 0.3, STONE, 0, base + 0.03 + h * 0.6, z, 30).rotation.x = Math.PI / 2
    t.box(w, h * 0.6, 0.01, ['matte', 0x120c09], 0, base + 0.03 + h * 0.3, z + 0.152, 0)
    t.can(w / 2, w / 2, 0.01, ['matte', 0x120c09], 0, base + 0.03 + h * 0.6, z + 0.151, 28).rotation.x = Math.PI / 2
    for (let i = 0; i < 9; i += 1) t.can(0.0, 0.03 + luck(i, 1) * 0.02, 0.09 + luck(i, 2) * 0.1, glow([0xff8a2c, 0xffc35a, 0xe8521a][i % 3]), (luck(i, 3) - 0.5) * w * 0.6, base + 0.1 + luck(i, 2) * 0.04, z + 0.158, 6)
    for (const s of [-1, 1]) t.can(0.022, 0.022, w * 0.7, ['darkWood'], 0, base + 0.05 + (s + 1) * 0.012, z + 0.165, 8).rotation.z = Math.PI / 2 + s * 0.14
    t.air('flame', 0, base + 0.07, z + 0.17, { n: 14, wide: w * 0.25, high: 0.16, size: 0.07, pace: 1.6, colour: 0xffa040, power: 0.55 })
    t.air('spark', 0, base + 0.1, z + 0.17, { n: 5, wide: w * 0.2, high: 0.3, size: 0.01, pace: 0.8, colour: 0xffb458, power: 1 })
    hot(t, 0, base + 0.14, z + 0.2, 1.3, 0.42)
    t.light(0, base + 0.25, z + 0.35, 0xff8436, 1.3, 2.6)
    // Wood for later, under it.
    for (let i = 0; i < 6; i += 1) t.can(0.045, 0.045, 0.02, ['wood', 0xd8b286], ((i % 3) - 1) * 0.1, t.z1 + 0.14 + Math.floor(i / 3) * 0.095, r * 0.985, 14).rotation.x = Math.PI / 2
  },
  /** Meat turning before upright heat. */
  kebabGrill(t) {
    const { W, D, H, z1 } = t
    t.box(W, H * 0.1, D, STEEL, 0, z1 + H * 0.05, 0, 0.01)
    t.box(W * 0.8, 0.03, D * 0.5, METAL, 0, z1 + H * 0.1, D * 0.16, 0.006)
    t.box(W, H * 0.78, D * 0.22, STEEL, 0, z1 + H * 0.49, -D * 0.36, 0.01)
    for (let i = 0; i < 4; i += 1) { t.box(W * 0.74, H * 0.13, 0.01, glow([0xff6a24, 0xff7a30][i % 2]), 0, z1 + H * (0.22 + i * 0.165), -D * 0.245, 0); t.box(W * 0.74, 0.008, 0.02, METAL, 0, z1 + H * (0.29 + i * 0.165), -D * 0.24, 0) }
    t.box(W, H * 0.07, D * 0.75, STEEL, 0, t.z2 - H * 0.035, -D * 0.1, 0.01)
    const meat = [[0.02, 0], [W * 0.12, 0.02], [W * 0.15, H * 0.1], [W * 0.2, H * 0.28], [W * 0.24, H * 0.48], [W * 0.25, H * 0.6], [W * 0.18, H * 0.66], [0.02, H * 0.68]]
    t.turned(meat, ['food', 0x9a5228], 0, z1 + H * 0.15, D * 0.1, 30)
    for (let i = 0; i < 40; i += 1) { const up = luck(i, 1); const a = luck(i, 2) * 6.28; const r = W * (0.14 + up * 0.11); t.box(0.05, 0.02, 0.012, ['food', [0x6f3416, 0xb0682f, 0xc78444][i % 3]], Math.sin(a) * r, z1 + H * (0.2 + up * 0.54), D * 0.1 + Math.cos(a) * r, 0.004).rotation.y = a }
    t.can(0.008, 0.008, H * 0.8, METAL, 0, z1 + H * 0.52, D * 0.1, 10)
    hot(t, 0, z1 + H * 0.5, -D * 0.1, W * 1.6, 0.34)
    t.light(0, z1 + H * 0.5, D * 0.2, 0xff7a34, 0.9, 1.8)
  },
  /** Chickens going round behind glass. */
  rotisserie(t) {
    const { W, D } = t
    const low = t.z1 + t.H * 0.42
    t.box(W, low - t.z1 - 0.06, D, STEEL, 0, (low + t.z1) / 2 + 0.03, 0, 0.012)
    for (const x of [-1, 1]) t.box(W / 2 - 0.03, low - t.z1 - 0.16, 0.02, ['steel', 0xcfd4d8], x * W / 4, (low + t.z1) / 2 + 0.03, D / 2, 0.006)
    t.box(W, t.z2 - low, 0.03, STEEL, 0, (low + t.z2) / 2, -D / 2 + 0.015, 0)
    for (const x of [-1, 1]) t.box(0.04, t.z2 - low, D, STEEL, x * (W / 2 - 0.02), (low + t.z2) / 2, 0, 0)
    t.box(W, 0.1, D, STEEL, 0, t.z2 - 0.05, 0, 0.01)
    t.box(W - 0.1, 0.012, 0.03, glow(0xffb45a), 0, t.z2 - 0.11, D * 0.2, 0)
    const rows = Math.max(1, Math.round((t.z2 - low - 0.15) / 0.24))
    for (let r = 0; r < rows; r += 1) {
      const y = low + 0.12 + r * (t.z2 - low - 0.22) / rows
      t.can(0.008, 0.008, W - 0.08, METAL, 0, y, 0, 8).rotation.z = Math.PI / 2
      const n = Math.max(2, Math.floor((W - 0.1) / 0.21))
      for (let i = 0; i < n; i += 1) {
        const x = ((i + 0.5) / n - 0.5) * (W - 0.12)
        const m = t.ball(0.075, ['food', [0xb5682c, 0xa5561f, 0xc27a38][(i + r) % 3]], x, y, 0)
        m.scale.set(1.15, 0.85, 1)
        for (const s of [-1, 1]) t.ball(0.03, ['food', 0xa5561f], x + 0.05 * s, y - 0.02, 0.06)
      }
    }
    t.box(W - 0.08, t.z2 - low - 0.12, 0.008, ['glass', 0xffffff], 0, (low + t.z2) / 2 - 0.03, D / 2 - 0.02, 0)
    t.glow(0, (low + t.z2) / 2, D * 0.2, W, 0xffa04a, 0.34)
    t.light(0, (low + t.z2) / 2, D * 0.4, 0xffa04a, 1, 2)
  },
  noodleBoiler(t) {
    const base = legs(t)
    shell(t, base, t.z2)
    t.box(t.W - 0.03, (t.z2 - base) * 0.66, 0.02, ['steel', 0xcfd4d8], 0, base + (t.z2 - base) * 0.38, t.D / 2, 0.008)
    knobs(t, 2, t.z2 - 0.08, t.D / 2 + 0.004)
    t.box(t.W - 0.08, 0.012, t.D * 0.66, ['gloss', 0xc9b98e], 0, t.z2 + 0.002, 0.03, 0)
    t.box(t.W, 0.24, 0.04, STEEL, 0, t.z2 + 0.12, -t.D / 2 + 0.02, 0.006)
    const n = Math.max(2, Math.round(t.W / 0.23))
    for (let i = 0; i < n; i += 1) for (const k of [0, 1]) {
      const [x, z] = [((i + 0.5) / n - 0.5) * (t.W - 0.08), 0.13 - k * 0.22]
      const strainer = () => {
        t.can(0.07, 0.055, 0.12, ['wire', 0xb4b8bd], x, t.z2 + 0.05, z, 18)
        t.can(0.058, 0.05, 0.03, ['food', 0xf0dca0], x, t.z2 + 0.02, z, 16)
        t.pipe([[x, t.z2 + 0.1, z + 0.07], [x, t.z2 + 0.13, z + 0.14], [x, t.z2 + 0.15, z + 0.24]], 0.008, BLACK, 6)
      }
      if (k) strainer()
      else t.tool('basket', [x, t.z2 + 0.145, z + 0.2], strainer)
    }
    t.air('bubble', 0, t.z2 + 0.012, 0.03, { n: 40, over: [t.W - 0.14, t.D * 0.56], high: 0.04, size: 0.022, pace: 1.4, colour: 0xfff4d8, power: 0.6 })
    t.steam(0, t.z2 + 0.05, 0, t.W * 0.32, 0.9, 0.4, 16)
  },
  /** Bamboo baskets on each other, steam out of the top. */
  steamerStack(t) {
    const r = Math.min(t.W, t.D) / 2
    const n = Math.max(1, Math.round((t.H - 0.05) / 0.12))
    const h = (t.H - 0.05) / n
    for (let i = 0; i < n; i += 1) {
      t.can(r * 0.97, r * 0.97, h - 0.012, ['matte', 0xe3c994], 0, t.z1 + (i + 0.5) * h, 0, 32)
      for (const s of [0.16, 0.84]) t.can(r, r, 0.012, ['matte', 0xb98f55], 0, t.z1 + (i + s) * h, 0, 32)
    }
    t.turned([[r, 0], [r * 0.98, 0.02], [r * 0.6, 0.042], [0, 0.05]], ['matte', 0xdcbc82], 0, t.z2 - 0.05, 0, 32)
    t.steam(0, t.z2, 0, r * 0.6, 0.7, 0.36, 12)
  },
  /** A hot plate guests sit round, a cook behind it. */
  teppanTable(t) {
    const wood = t.look('top', ['darkWood'], 'painted')
    t.box(t.W, t.H - 0.05, t.D * 0.6, t.look('base', ['satin', 0x2c2d31]), 0, t.z1 + (t.H - 0.05) / 2, -t.D * 0.12, 0.01)
    t.box(t.W, 0.05, t.D, wood, 0, t.z2 - 0.025, 0, 0.012)
    t.box(t.W * 0.66, 0.014, t.D * 0.48, ['steel', 0x8d9298], 0, t.z2 + 0.005, -t.D * 0.14, 0.004)
    onTop(t, t.W * 0.5, t.D * 0.3, t.z2 + 0.012, -t.D * 0.14, 16, 3)
    const n = Math.max(2, Math.floor(t.W / 0.58))
    for (let i = 0; i < n; i += 1) { const x = ((i + 0.5) / n - 0.5) * t.W; t.turned([[0, 0], [0.06, 0], [0.1, 0.012], [0.098, 0.015], [0, 0.005]], WHITE, x, t.z2, t.D * 0.34, 26) }
    t.steam(0, t.z2 + 0.03, -t.D * 0.14, t.W * 0.2, 0.6, 0.26, 12)
    t.seats()
  },
  inductionHob(t) {
    const base = legs(t, 0.015)
    t.box(t.W, t.z2 - base, t.D, BLACK, 0, (base + t.z2) / 2, 0, 0.008)
    t.box(t.W - 0.02, 0.006, t.D * 0.76, ['gloss', 0x101013], 0, t.z2 + 0.002, -t.D * 0.1, 0.002)
    t.can(t.W * 0.34, t.W * 0.34, 0.002, ['satin', 0x54565c], 0, t.z2 + 0.006, -t.D * 0.1, 32)
    t.can(t.W * 0.32, t.W * 0.32, 0.003, ['gloss', 0x141418], 0, t.z2 + 0.006, -t.D * 0.1, 32)
    t.box(t.W * 0.3, 0.004, 0.025, glow(0xff4a3a), 0, t.z2 + 0.001, t.D * 0.39, 0)
  },
  /** An oven of thick iron with coals in it. */
  charcoalOven(t) {
    const base = t.z1 + t.H * 0.38
    const look = t.look('front', ['satin', 0x9c2a1c])
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.box(0.05, base - t.z1, 0.05, BLACK, x * (t.W / 2 - 0.05), (base + t.z1) / 2, z * (t.D / 2 - 0.06), 0)
    t.box(t.W - 0.06, 0.02, t.D - 0.08, BLACK, 0, t.z1 + 0.18, 0, 0)
    const top = t.z2 - t.H * 0.14
    t.box(t.W, top - base, t.D - 0.06, BLACK, 0, (base + top) / 2, -0.03, 0.02)
    t.box(t.W - 0.08, (top - base) * 0.62, 0.05, look, 0, base + (top - base) * 0.6, t.D / 2 - 0.04, 0.014)
    t.box(t.W * 0.5, (top - base) * 0.24, 0.006, glow(0xb4481a), 0, base + (top - base) * 0.62, t.D / 2 - 0.012, 0)
    t.box(t.W - 0.08, (top - base) * 0.2, 0.05, look, 0, base + (top - base) * 0.14, t.D / 2 - 0.04, 0.01)
    bar(t, 0, base + (top - base) * 0.86, t.D / 2 - 0.02, t.W * 0.6)
    t.can(0.07, 0.07, t.z2 - top, METAL, 0, (t.z2 + top) / 2, -t.D * 0.2, 18)
    t.can(0.06, 0.06, 0.02, WHITE, t.W * 0.3, base + (top - base) * 0.36, t.D / 2 - 0.01, 20).rotation.x = Math.PI / 2
    hot(t, 0, base + (top - base) * 0.6, t.D / 2 + 0.03, 0.9)
    t.light(0, base + (top - base) * 0.6, t.D / 2 + 0.2, 0xff7a34, 0.7, 1.6)
  },
  /** Pans of food kept warm in water. */
  bainMarie(t) {
    const base = legs(t)
    shell(t, base, t.z2)
    const n = Math.max(1, Math.round(t.W / 0.6))
    for (let i = 0; i < n; i += 1) t.box(t.W / n - 0.03, (t.z2 - base) * 0.7, 0.02, ['steel', 0xcfd4d8], ((i + 0.5) / n - 0.5) * t.W, base + (t.z2 - base) * 0.4, t.D / 2, 0.006)
    knobs(t, n, t.z2 - 0.07, t.D / 2 + 0.004)
    const k = Math.max(2, Math.round(t.W / 0.34))
    for (let i = 0; i < k; i += 1) for (const s of [0, 1]) {
      const [x, z, w, d] = [((i + 0.5) / k - 0.5) * (t.W - 0.06), (s ? -1 : 1) * t.D * 0.21, t.W / k - 0.04, t.D * 0.37]
      t.box(w, 0.02, d, PALE, x, t.z2 + 0.004, z, 0)
      t.box(w - 0.03, 0.012, d - 0.03, ['food', [0xc4562a, 0xe0a640, 0x6d7f2c, 0x8a4a1c, 0xf0e2c0][(i * 2 + s) % 5]], x, t.z2 + 0.012, z, 0)
      for (let q = 0; q < 6; q += 1) t.crumb(0.02, ['food', FOOD[(i + s + q) % FOOD.length]], x + (luck(q, i) - 0.5) * (w - 0.08), t.z2 + 0.02, z + (luck(q, i + s + 4) - 0.5) * (d - 0.08))
    }
    t.steam(0, t.z2 + 0.04, 0, t.W * 0.3, 0.45, 0.26, 12)
  },
  /** Lamps on cables that keep the pass warm. */
  heatLamps(t) {
    const n = Math.max(2, Math.round(t.W / 0.4))
    const look = t.look('shade', ['metal', 0xb87333])
    t.box(t.W, 0.03, 0.05, BLACK, 0, t.z2 - 0.015, 0, 0)
    for (let i = 0; i < n; i += 1) {
      const x = ((i + 0.5) / n - 0.5) * t.W
      t.turned([[0.11, 0], [0.105, 0.05], [0.06, 0.16], [0.03, 0.2], [0.03, 0.24]], look, x, t.z1, 0, 28)
      t.can(0.09, 0.09, 0.004, glow(0xff9a4a), x, t.z1 + 0.012, 0, 24)
      t.can(0.005, 0.005, t.z2 - t.z1 - 0.24, BLACK, x, (t.z2 + t.z1 + 0.24) / 2, 0, 6)
      t.glow(x, t.z1 - 0.02, 0, 0.5, 0xff8a3a, 0.36)
      t.beam(x, t.z1, 0, 0.09, 0.2, 0.4, 0xffa95a, 0.25)
    }
    t.light(0, t.z1 - 0.1, 0, 0xff9a4a, 1.1, 2)
  },
}
