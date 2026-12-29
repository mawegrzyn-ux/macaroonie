// The bar and the coffee corner in 3D (kinds.js, whose tools these draw with).

import { BLACK, C, GREY, METAL, STEEL, WHITE, glow } from './palette.js'

const WARM = 0xffd79a
const BEANS = ['food', 0x3b2114]
/** Bottles of all sorts side by side, `deep` rows of them. */
function row(t, w, y, z, colours, high = 0.3) {
  const n = Math.max(1, Math.floor(w / 0.085))
  for (let i = 0; i < n; i += 1) {
    const x = (i - (n - 1) / 2) * 0.085
    const [look, h] = [['gloss', colours[(i * 5 + 1) % colours.length]], high * (0.86 + (i * 7 % 5) * 0.035)]
    t.can(0.034, 0.034, h * 0.62, look, x, y + h * 0.31, z, 10)
    t.can(0.012, 0.03, h * 0.14, look, x, y + h * 0.69, z, 10)
    t.can(0.012, 0.012, h * 0.24, i % 3 ? look : ['satin', 0x1c1c1e], x, y + h * 0.88, z, 8)
  }
}
const SPIRITS = [0xb5712a, 0xd9c9a0, 0x2f5c3c, 0x7c2f1c, 0xbfd2da, 0x35506b, 0xd39a35]
const WINES = [0x2c3b22, 0x3a1218, 0xb9a45c, 0x243322]

export const BAR = {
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
  coffeeGrinder(t) {
    const { W, D, H, z1 } = t
    t.box(W * 0.8, 0.03, D * 0.9, BLACK, 0, z1 + 0.015, 0, 0.006)
    t.box(W * 0.62, H * 0.6, D * 0.45, ['satin', 0x33363a], 0, z1 + H * 0.33, -D * 0.12, 0.02)
    t.box(W * 0.34, 0.05, D * 0.26, METAL, 0, z1 + H * 0.5, D * 0.2, 0.01)
    for (const x of [-1, 1]) t.box(0.012, 0.012, D * 0.3, METAL, x * W * 0.12, z1 + H * 0.3, D * 0.22, 0)
    t.can(W * 0.42, W * 0.2, H * 0.3, ['jar', 0xffffff], 0, z1 + H * 0.79, -D * 0.1, 24)
    t.can(W * 0.34, W * 0.18, H * 0.2, BEANS, 0, z1 + H * 0.74, -D * 0.1, 20)
    t.can(W * 0.43, W * 0.43, 0.02, BLACK, 0, t.z2 - 0.02, -D * 0.1, 24)
  },
  beanMachine(t) {
    const { W, D, H, z1 } = t
    const f = D / 2
    t.box(W, H * 0.8, D * 0.62, BLACK, 0, z1 + H * 0.4, -D * 0.19, 0.02)
    t.box(W, H * 0.34, D * 0.9, BLACK, 0, z1 + H * 0.63, -D * 0.05, 0.02)
    t.box(W, 0.05, D, BLACK, 0, z1 + 0.025, 0, 0.01)
    t.box(W * 0.8, 0.006, D * 0.3, ['grate', 0xffffff], 0, z1 + 0.053, D * 0.28, 0)
    t.box(W * 0.62, H * 0.2, 0.006, glow(0x3f7ea6), 0, z1 + H * 0.67, D * 0.402, 0)
    for (let i = 0; i < 6; i += 1) t.box(W * 0.15, H * 0.06, 0.004, glow(i % 2 ? 0xe9d8b8 : 0xb98a56), (i % 3 - 1) * W * 0.19, z1 + H * (i > 2 ? 0.63 : 0.71), D * 0.406, 0)
    t.box(W * 0.2, H * 0.09, 0.07, METAL, 0, z1 + H * 0.43, f - 0.12, 0.01)
    for (const x of [-1, 1]) t.can(W * 0.2, W * 0.16, H * 0.2, ['jar', 0xffffff], x * W * 0.24, z1 + H * 0.9, -D * 0.15, 20)
    for (const x of [-1, 1]) t.can(W * 0.16, W * 0.13, H * 0.12, BEANS, x * W * 0.24, z1 + H * 0.87, -D * 0.15, 18)
  },
  filterCoffee(t) {
    const { W, D, H, z1 } = t
    t.box(W, H * 0.12, D, STEEL, 0, z1 + H * 0.06, 0, 0.01)
    t.box(W, H * 0.8, D * 0.32, STEEL, 0, z1 + H * 0.48, -D * 0.34, 0.01)
    t.box(W, H * 0.2, D * 0.94, STEEL, 0, z1 + H * 0.9, -D * 0.03, 0.01)
    t.can(W * 0.36, W * 0.22, H * 0.16, BLACK, 0, z1 + H * 0.73, D * 0.14, 20)
    t.can(W * 0.26, W * 0.38, H * 0.34, ['jar', 0xffffff], 0, z1 + H * 0.32, D * 0.14, 24)
    t.can(W * 0.33, W * 0.36, H * 0.2, ['gloss', 0x2a150b], 0, z1 + H * 0.24, D * 0.14, 22)
    t.pipe([[0, z1 + H * 0.44, D * 0.14 + W * 0.3], [0, z1 + H * 0.42, D * 0.14 + W * 0.52], [0, z1 + H * 0.22, D * 0.14 + W * 0.5], [0, z1 + H * 0.2, D * 0.14 + W * 0.34]], 0.009, BLACK)
  },
  cupStack(t) {
    const cup = [[0, 0], [0.024, 0.002], [0.041, 0.055], [0.037, 0.055], [0.02, 0.006]]
    const n = Math.max(1, Math.floor(t.W / 0.1))
    const deep = Math.max(1, Math.floor(t.D / 0.15))
    for (let i = 0; i < n; i += 1) for (let k = 0; k < deep; k += 1) {
      const [x, z] = [(i - (n - 1) / 2) * 0.1, (k - (deep - 1) / 2) * 0.15]
      const saucers = k === 0 && i % 2 === 0
      for (let j = 0; j < (saucers ? 8 : 3); j += 1) t.turned(saucers ? [[0, 0], [0.03, 0.001], [0.062, 0.014], [0.06, 0.017], [0.028, 0.005]] : cup, WHITE, x, t.z1 + j * (saucers ? 0.014 : 0.05), z, 20)
    }
  },
  blender(t) {
    const r = Math.min(t.W, t.D) / 2
    t.box(r * 1.7, t.H * 0.36, r * 1.7, BLACK, 0, t.z1 + t.H * 0.18, 0, 0.02)
    t.knob(r * 0.24, 0, t.z1 + t.H * 0.16, r * 0.85)
    t.can(r * 0.78, r * 0.55, t.H * 0.54, ['jar', 0xffffff], 0, t.z1 + t.H * 0.63, 0, 24)
    t.can(r * 0.66, r * 0.52, t.H * 0.32, ['gloss', 0xd8627a], 0, t.z1 + t.H * 0.53, 0, 22)
    t.can(r * 0.8, r * 0.8, t.H * 0.08, BLACK, 0, t.z2 - t.H * 0.05, 0, 24)
    t.pipe([[r * 0.7, t.z1 + t.H * 0.82, 0], [r * 1.05, t.z1 + t.H * 0.78, 0], [r * 1.0, t.z1 + t.H * 0.5, 0], [r * 0.6, t.z1 + t.H * 0.46, 0]], 0.01, BLACK)
  },
  /** Oranges in a basket on top, juice out at the front. */
  juicer(t) {
    const { W, D, H, z1 } = t
    t.box(W * 0.9, H * 0.12, D, STEEL, 0, z1 + H * 0.06, 0, 0.01)
    t.box(W * 0.9, H * 0.54, D * 0.5, ['satin', 0xe07b22], 0, z1 + H * 0.39, -D * 0.22, 0.03)
    t.box(W * 0.78, H * 0.3, 0.1, ['jar', 0xffffff], 0, z1 + H * 0.5, D * 0.08, 0.01)
    for (const x of [-1, 1]) t.ball(W * 0.13, ['gloss', 0xf09a2e], x * W * 0.18, z1 + H * 0.5, D * 0.06)
    t.box(0.05, 0.05, 0.08, METAL, 0, z1 + H * 0.3, D * 0.14, 0.008)
    t.can(W * 0.14, W * 0.12, H * 0.16, ['gloss', 0xf2a93b], 0, z1 + H * 0.2, D * 0.22, 18)
    t.can(W * 0.42, W * 0.3, H * 0.16, ['wire', 0xb9bfc4], 0, z1 + H * 0.74, -D * 0.1, 24)
    for (let i = 0; i < 13; i += 1) { const a = i * 2.4; const r = i < 9 ? W * 0.27 * Math.sqrt((i + 0.5) / 9) : W * 0.12; t.ball(0.042, ['satin', 0xef8f22], Math.sin(a) * r, z1 + H * (i < 9 ? 0.8 : 0.89), -D * 0.1 + Math.cos(a) * r) }
  },
  teaSealer(t) {
    const { W, D, H, z1 } = t
    t.box(W, H * 0.1, D, WHITE, 0, z1 + H * 0.05, 0, 0.015)
    t.box(W * 0.86, H * 0.9, D * 0.4, WHITE, 0, z1 + H * 0.5, -D * 0.28, 0.02)
    t.box(W * 0.86, H * 0.3, D * 0.8, WHITE, 0, z1 + H * 0.8, -D * 0.08, 0.02)
    t.box(W * 0.4, H * 0.1, 0.006, glow(0x7fd0b0), -W * 0.12, z1 + H * 0.84, D * 0.322, 0)
    t.can(0.055, 0.055, W * 0.7, ['satin', 0xe58fa6], 0, t.z2 - 0.02, -D * 0.2, 20).rotation.z = Math.PI / 2
    t.box(W * 0.5, 0.015, D * 0.5, METAL, 0, z1 + H * 0.38, D * 0.12, 0)
    t.can(0.045, 0.034, H * 0.24, ['gloss', 0xc9a27c], 0, z1 + H * 0.5, D * 0.14, 20)
    for (let i = 0; i < 9; i += 1) t.crumb(0.009, ['gloss', 0x1d120d], Math.sin(i * 2.4) * 0.033, z1 + H * 0.415 + (i % 3) * 0.012, D * 0.14 + Math.cos(i * 2.4) * 0.033)
  },
  /** A counter to stand at, with a rail for a foot. */
  barCounter(t) {
    const { W, D, z1 } = t
    const front = t.look('front', ['darkWood'], 'painted')
    const f = D / 2 - 0.12
    t.box(W, t.H - 0.05, D - 0.2, front, 0, (z1 + t.z2) / 2 - 0.025, -0.06, 0.006)
    const n = Math.max(1, Math.round(W / 0.6))
    for (let i = 0; i < n; i += 1) t.box(W / n - 0.1, t.H * 0.6, 0.03, front, -W / 2 + (i + 0.5) * W / n, z1 + t.H * 0.5, f - 0.03, 0.01)
    t.box(W + 0.02, 0.05, D, t.look('top', ['wood'], 'painted'), 0, t.z2 - 0.025, 0, 0.012)
    t.can(0.02, 0.02, W - 0.08, ['metal', C.brass], 0, z1 + 0.2, f + 0.1, 14).rotation.z = Math.PI / 2
    const k = Math.max(2, Math.round(W / 1.1) + 1)
    for (let i = 0; i < k; i += 1) t.box(0.02, 0.02, 0.12, ['metal', C.brass], (i / (k - 1) - 0.5) * (W - 0.2), z1 + 0.2, f + 0.05, 0)
  },
  backBar(t) {
    const { W, D, H, z1 } = t
    const wood = t.look('frame', ['darkWood'], 'painted')
    const low = Math.min(0.95, H * 0.43)
    t.box(W, low, D, wood, 0, z1 + low / 2, 0, 0.006)
    t.fronts(W - 0.04, z1 + 0.06, low - 0.12, D / 2, Math.max(1, Math.round(W / 0.6)), 1, wood)
    t.box(W, 0.035, D + 0.02, ['marble'], 0, z1 + low + 0.018, 0, 0.006)
    t.box(W, H - low, 0.03, wood, 0, z1 + (H + low) / 2, -D / 2 + 0.015, 0)
    t.box(W - 0.12, H - low - 0.14, 0.01, ['metal', 0x9aa6ad], 0, z1 + (H + low) / 2, -D / 2 + 0.034, 0)
    for (const x of [-1, 1]) t.box(0.05, H - low, D * 0.7, wood, x * (W / 2 - 0.025), z1 + (H + low) / 2, -D * 0.15, 0.004)
    t.box(W, 0.06, D * 0.74, wood, 0, t.z2 - 0.03, -D * 0.13, 0.006)
    const shelves = Math.max(1, Math.floor((H - low - 0.1) / 0.38))
    for (let i = 0; i < shelves; i += 1) {
      const y = z1 + low + 0.04 + i * 0.38
      if (i) { t.box(W - 0.1, 0.022, D * 0.55, wood, 0, y, -D * 0.2, 0); t.box(W - 0.12, 0.006, 0.01, glow(WARM), 0, y - 0.014, -D * 0.2 + D * 0.26, 0) }
      row(t, W - 0.2, y + 0.011, -D * 0.2, SPIRITS)
    }
    for (const x of [-0.3, 0.3]) t.glow(x * W, z1 + low + 0.45, 0, 0.9, 0xffc27a, 0.22)
  },
  beerTaps(t) {
    const { W, H, z1 } = t
    const chrome = ['metal', 0xd8dde0]
    for (const x of [-1, 1]) t.can(0.032, 0.04, H * 0.62, chrome, x * W * 0.32, z1 + H * 0.31, 0, 20)
    t.can(0.045, 0.045, W, chrome, 0, z1 + H * 0.64, 0, 20).rotation.z = Math.PI / 2
    const n = Math.max(2, Math.round(W / 0.11))
    for (let i = 0; i < n; i += 1) {
      const x = ((i + 0.5) / n - 0.5) * W * 0.92
      t.can(0.011, 0.011, 0.07, chrome, x, z1 + H * 0.62, 0.065, 10).rotation.x = Math.PI / 2
      t.can(0.008, 0.01, 0.07, chrome, x, z1 + H * 0.56, 0.1, 10)
      t.box(0.03, H * 0.3, 0.02, ['gloss', [0xb5301f, 0x2f5c3c, 0xd39a35, 0x27506e][i % 4]], x, z1 + H * 0.83, 0.06, 0.008).rotation.x = 0.12
    }
    t.box(W, 0.015, 0.14, ['grate', 0xffffff], 0, z1 + 0.008, 0.09, 0)
  },
  /** A sink, a well for ice, and bottles on a rail before them. */
  barSink(t) {
    const { W, D, H, z1 } = t
    const f = D / 2 - 0.12
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.018, 0.018, H - 0.05, METAL, x * (W / 2 - 0.05), z1 + H / 2 - 0.02, z * (D / 2 - 0.12) - 0.05, 12)
    t.box(W, 0.2, D - 0.12, STEEL, 0, t.z2 - 0.1, -0.06, 0.008)
    t.box(W * 0.42, 0.012, D * 0.52, ['metal', 0x666c72], -W * 0.24, t.z2 - 0.001, -0.06, 0)
    t.box(W * 0.42, 0.012, D * 0.52, ['metal', 0x666c72], W * 0.24, t.z2 - 0.001, -0.06, 0)
    for (let i = 0; i < 26; i += 1) t.box(0.03, 0.03, 0.03, ['gloss', 0xe6f1f6], W * 0.24 + (((i * 7) % 13) / 12 - 0.5) * W * 0.34, t.z2 + 0.008, -0.06 + (((i * 5) % 11) / 10 - 0.5) * D * 0.42, 0.005).rotation.set(i, i * 2, 0)
    t.pipe([[-W * 0.24, t.z2, -D / 2 + 0.03], [-W * 0.24, t.z2 + 0.24, -D / 2 + 0.04], [-W * 0.24, t.z2 + 0.26, -D / 2 + 0.16], [-W * 0.24, t.z2 + 0.18, -D / 2 + 0.2]], 0.01, METAL)
    t.box(W, 0.015, 0.1, STEEL, 0, t.z2 - 0.28, f + 0.06, 0)
    t.box(W, 0.05, 0.008, STEEL, 0, t.z2 - 0.2, f + 0.11, 0)
    row(t, W - 0.05, t.z2 - 0.272, f + 0.06, SPIRITS)
  },
  wineRack(t) {
    const { W, D, H, z1 } = t
    const wood = t.look('frame', ['darkWood'], 'painted')
    const [n, k] = [Math.max(1, Math.round(W / 0.125)), Math.max(1, Math.round(H / 0.125))]
    for (let i = 0; i <= n; i += 1) t.box(0.014, H, D, wood, (i / n - 0.5) * (W - 0.014), z1 + H / 2, 0, 0)
    for (let i = 0; i <= k; i += 1) t.box(W, 0.014, D, wood, 0, z1 + 0.007 + i * (H - 0.014) / k, 0, 0)
    for (let i = 0; i < n; i += 1) for (let j = 0; j < k; j += 1) {
      if ((i * 5 + j * 3) % 7 === 0) continue
      const [x, y] = [((i + 0.5) / n - 0.5) * W, z1 + (j + 0.36) * H / k]
      t.can(0.038, 0.038, D * 0.6, ['gloss', WINES[(i + j * 3) % 4]], x, y, -D * 0.16, 12).rotation.x = Math.PI / 2
      t.can(0.014, 0.034, D * 0.34, ['gloss', WINES[(i + j * 3) % 4]], x, y, D * 0.3, 10).rotation.x = Math.PI / 2
      t.can(0.016, 0.016, 0.05, ['satin', [0x7a1420, 0xb58a3a, 0x222222][(i + j) % 3]], x, y, D * 0.47, 10).rotation.x = Math.PI / 2
    }
  },
  wineBottles(t) {
    row(t, t.W, t.z1, 0, WINES, t.H)
    const n = Math.max(1, Math.floor(t.W / 0.085))
    for (let i = 0; i < n; i += 1) t.can(0.0348, 0.0348, t.H * 0.24, ['matte', 0xeee6d2], (i - (n - 1) / 2) * 0.085, t.z1 + t.H * 0.28, 0, 12)
  },
  /** Glasses upside down on rails that hang from the ceiling. */
  glassRack(t) {
    const { W, D } = t
    const y = t.z1 + 0.26
    for (const x of [-1, 1]) for (const z of [-1, 1]) t.can(0.006, 0.006, t.z2 - y, METAL, x * (W / 2 - 0.05), (t.z2 + y) / 2, z * (D / 2 - 0.05), 8)
    for (const z of [-1, 1]) t.box(W, 0.02, 0.02, ['metal', C.brass], 0, y, z * (D / 2 - 0.02), 0)
    const n = Math.max(1, Math.floor(W / 0.11))
    for (let i = 0; i < n; i += 1) {
      const x = ((i + 0.5) / n - 0.5) * W
      t.box(0.012, 0.012, D, ['metal', C.brass], x + 0.05, y, 0, 0)
      for (let k = 0; k < 3; k += 1) {
        const z = (k - 1) * D * 0.31
        t.can(0.033, 0.033, 0.003, ['gloss', 0xdfe9ec], x, y - 0.008, z, 16)
        t.can(0.004, 0.004, 0.09, ['gloss', 0xdfe9ec], x, y - 0.055, z, 6)
        t.turned([[0.03, 0], [0.041, 0.045], [0.03, 0.085], [0.004, 0.1]], ['jar', 0xffffff], x, y - 0.2, z, 18)
      }
    }
  },
}
