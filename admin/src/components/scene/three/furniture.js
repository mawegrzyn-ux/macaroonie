// Seats and tables in 3D (kinds.js, whose tools these draw with), at any size. Those with a file are drawn from it by kinds.js.

import * as THREE from 'three'
import { BLACK, DARK, METAL, STEEL, glow } from './palette.js'

/** A padded bench with a high back; `ends` closes its sides. */
function bench(t, ends) {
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
  if (ends) for (const s of [-1, 1]) t.box(0.035, 0.6, D - 0.02, wood, s * (W / 2 - 0.018), z1 + 0.3, 0, 0.006)
}

const round = (t, top, base) => { t.can(t.W / 2, t.W / 2 - 0.01, 0.04, top, 0, t.z2 - 0.02, 0, 40); t.can(0.035, 0.035, t.H - 0.04, base, 0, (t.z1 + t.z2) / 2 - 0.02, 0, 12); t.can(t.W * 0.32, t.W * 0.34, 0.025, base, 0, t.z1 + 0.0125, 0, 28) }
const top = t => t.look('top', ['wood'], 'painted')
const legs = (t, look, thick, high, [w, d] = [t.W, t.D], z = 0) => { for (const x of [-1, 1]) for (const s of [-1, 1]) t.box(thick, high, thick, look, x * (w / 2 - thick), t.z1 + high / 2, z + s * (d / 2 - thick), 0.004) }

export const FURNITURE = {
  /** A bench for two or more with a padded back: another one back to back makes the usual pair. */
  booth(t) { bench(t, true) },
  /** One along a wall, with nothing at its ends. */
  banquette(t) { bench(t, false) },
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
  /** A table with a straight edge: a small one on a post, a larger one on legs. */
  diningTable(t) {
    const base = t.look('base', BLACK)
    t.box(t.W, 0.04, t.D, top(t), 0, t.z2 - 0.02, 0, 0.008)
    if (t.W <= 0.85) { t.box(0.07, t.H - 0.05, 0.07, base, 0, (t.z1 + t.z2) / 2 - 0.02, 0, 0.006); t.box(t.W * 0.62, 0.025, t.D * 0.62, base, 0, t.z1 + 0.0125, 0, 0.006) } else {
      legs(t, base, 0.05, t.H - 0.04)
      for (const s of [-1, 1]) t.box(t.W - 0.15, 0.06, 0.025, base, 0, t.z2 - 0.07, s * (t.D / 2 - 0.05), 0)
    }
    t.seats()
  },
  highTable(t) {
    const base = t.look('base', BLACK)
    round(t, top(t), base)
    t.mesh(new THREE.TorusGeometry(t.W * 0.24, 0.011, 8, 32).rotateX(Math.PI / 2), base[0], base[1], 0, t.z1 + 0.3, 0)
    for (let i = 0; i < 2; i += 1) t.box(t.W * 0.48, 0.014, 0.014, base, 0, t.z1 + 0.3, 0, 0).rotation.y = i * Math.PI / 2
    t.seats()
  },
  /** A narrow top to eat at, along a window or a wall. */
  windowBar(t) {
    const base = t.look('base', BLACK)
    t.box(t.W, 0.045, t.D, top(t), 0, t.z2 - 0.022, 0, 0.008)
    const n = Math.max(2, Math.round(t.W / 1.2) + 1)
    for (let i = 0; i < n; i += 1) {
      const x = (i / (n - 1) - 0.5) * (t.W - 0.12)
      t.box(0.045, t.H - 0.045, 0.045, base, x, (t.z1 + t.z2) / 2 - 0.022, -t.D / 2 + 0.05, 0.004)
      t.box(0.03, 0.03, t.D * 0.7, base, x, t.z2 - 0.06, -t.D * 0.1, 0)
      t.box(0.06, 0.012, 0.3, base, x, t.z1 + 0.006, -t.D / 2 + 0.16, 0)
    }
    t.box(t.W - 0.1, 0.03, 0.03, base, 0, t.z1 + 0.28, -t.D / 2 + 0.05, 0)
    t.seats()
  },
  lowTable(t) {
    const base = t.look('base', ['darkWood'], 'satin')
    t.box(t.W, 0.035, t.D, top(t), 0, t.z2 - 0.018, 0, 0.008)
    legs(t, base, 0.04, t.H - 0.03)
    t.box(t.W - 0.1, 0.018, t.D - 0.1, base, 0, t.z1 + t.H * 0.32, 0, 0.004)
  },
  /** Two benches and a table in one frame. */
  picnicTable(t) {
    const wood = t.look('all', ['wood'], 'painted')
    const bench = t.z1 + t.H * 0.6
    const planks = (w, y, z, n) => { for (let i = 0; i < n; i += 1) t.box(t.W, 0.035, w / n - 0.012, wood, 0, y, z + (i + 0.5) * w / n - w / 2, 0.006) }
    planks(t.D * 0.48, t.z2 - 0.018, 0, 5)
    for (const s of [-1, 1]) planks(t.D * 0.18, bench, s * t.D * 0.41, 2)
    for (const x of [-1, 1]) {
      const at = x * (t.W / 2 - 0.25)
      t.box(0.04, 0.09, t.D, wood, at, bench - 0.06, 0, 0.004)
      t.box(0.04, 0.09, t.D * 0.46, wood, at, t.z2 - 0.08, 0, 0.004)
      for (const s of [-1, 1]) { const high = t.H - 0.04; const lean = t.D * 0.2; const leg = t.box(0.04, Math.hypot(high, lean), 0.09, wood, at + 0.04, t.z1 + high / 2, s * (t.D * 0.18 + lean / 2), 0.004); leg.rotation.x = -s * Math.atan2(lean, high) }
    }
  },
  /** Two benches face to face with a table between them. */
  boothPair(t) {
    const deep = Math.min(0.62, t.D * 0.36)
    const l = t.o.look || {}
    for (const s of [-1, 1]) t.put('booth', [t.W, deep], [t.z1, t.z2], { back: s * (t.D / 2 - deep / 2), turn: s > 0 ? Math.PI : 0, look: l })
    t.put('diningTable', [t.W - 0.12, t.D - deep * 2 + 0.2], [t.z1, t.z1 + 0.75], { look: { top: l.top, base: l.base } })
  },
  /** A bench round a corner, the corner at its back on the left, with a table. */
  cornerBooth(t) {
    const deep = Math.min(0.62, t.W * 0.4, t.D * 0.4)
    const l = t.o.look || {}
    const z = [t.z1, t.z2]
    t.put('banquette', [t.W, deep], z, { back: -t.D / 2 + deep / 2, look: l })
    t.put('banquette', [t.D - deep + 0.1, deep], z, { x: -t.W / 2 + deep / 2, back: deep / 2 - 0.05, turn: Math.PI / 2, look: l })
    const [w, d] = [t.W - deep, t.D - deep]
    t.put('diningTable', [Math.max(0.5, w - 0.25), Math.max(0.5, d - 0.25)], [t.z1, t.z1 + 0.75], { x: deep / 2 - 0.02, back: deep / 2 - 0.02, look: { top: l.top, base: l.base } })
  },
  metalChair(t) {
    const look = t.look('all', ['satin', 0x3d4247])
    const { W, D, z1 } = t
    const sit = z1 + t.H * 0.53
    t.box(W - 0.04, 0.02, D - 0.09, look, 0, sit, 0.02, 0.008)
    for (const x of [-1, 1]) {
      t.pipe([[x * (W / 2 - 0.05), sit, D / 2 - 0.06], [x * (W / 2 - 0.03), z1 + 0.2, D / 2 - 0.035], [x * (W / 2 - 0.02), z1, D / 2 - 0.02]], 0.012, look)
      t.pipe([[x * (W / 2 - 0.02), z1, -D / 2 + 0.02], [x * (W / 2 - 0.04), sit, -D / 2 + 0.07], [x * (W / 2 - 0.05), t.z2 - 0.06, -D / 2 + 0.02], [x * (W / 2 - 0.1), t.z2, -D / 2 + 0.015]], 0.012, look, 20)
    }
    t.box(W - 0.18, 0.05, 0.018, look, 0, t.z2 - 0.015, -D / 2 + 0.015, 0.006)
    t.box(0.13, t.z2 - sit - 0.05, 0.012, look, 0, (t.z2 + sit) / 2 - 0.02, -D / 2 + 0.035, 0.004).rotation.x = -0.08
    for (const z of [-1, 1]) t.box(W - 0.08, 0.014, 0.014, look, 0, z1 + 0.19, z * (D / 2 - 0.045), 0)
  },
  /** A plastic shell on wooden legs. */
  mouldedChair(t) {
    const seat = t.look('seat', ['satin', 0x8fa39a])
    const wood = t.look('frame', ['wood'], 'painted')
    const { W, D, z1 } = t
    const sit = z1 + t.H * 0.55
    // Its side as a line, as wide as the seat, bent up a little at its edges.
    const side = [[D / 2 - 0.02, -0.03], [D / 2 - 0.07, 0.01], [0, 0], [-D / 2 + 0.14, 0.015], [-D / 2 + 0.07, 0.09], [-D / 2 + 0.04, t.z2 - sit - 0.06], [-D / 2 + 0.02, t.z2 - sit]]
    const line = new THREE.CatmullRomCurve3(side.map(([z, y]) => new THREE.Vector3(0, y, z)), false, 'centripetal')
    const [n, m] = [22, 8]
    const at = []
    for (let i = 0; i <= n; i += 1) {
      const p = line.getPoint(i / n)
      const wide = (W / 2) * Math.min(1, 0.72 + Math.sin(i / n * Math.PI) * 0.42)
      for (let k = 0; k <= m; k += 1) { const a = k / m * 2 - 1; const bend = a ** 4 * 0.05; at.push([a * wide, p.y + bend * (i / n < 0.55 ? 1 : 0.2), p.z + bend * (i / n < 0.55 ? 0 : 1)]) }
    }
    for (const way of [0, 1]) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(at.flatMap(([x, y, z]) => [x, y - way * 0.012, z - way * 0.006]), 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(at.flatMap(([x, , z]) => [x, z]), 2))
      const faces = []
      for (let i = 0; i < n; i += 1) for (let k = 0; k < m; k += 1) { const a = i * (m + 1) + k; const b = a + m + 1; faces.push(...(way ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1])) }
      g.setIndex(faces)
      g.computeVertexNormals()
      t.mesh(g, seat[0], seat[1], 0, sit, 0)
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) { const leg = t.can(0.014, 0.01, sit - z1, wood, x * W * 0.32, (z1 + sit) / 2 - 0.01, z * D * 0.3, 10); leg.rotation.set(-z * 0.14, 0, x * 0.14) }
    t.box(W * 0.5, 0.02, 0.02, DARK, 0, sit - 0.03, 0, 0)
  },
  sofa(t) {
    const seat = t.look('seat', ['leather', 0x7d8a78])
    const wood = t.look('frame', ['darkWood'], 'painted')
    const { W, D, H, z1 } = t
    const arm = Math.min(0.16, W * 0.12)
    legs(t, wood, 0.05, 0.12, [W - 0.06, D - 0.06])
    t.box(W, 0.16, D, seat, 0, z1 + 0.2, 0, 0.03)
    for (const x of [-1, 1]) t.box(arm, H * 0.6, D, seat, x * (W - arm) / 2, z1 + 0.12 + H * 0.3, 0, 0.045)
    t.box(W - arm * 1.6, H - 0.2, 0.2, seat, 0, z1 + 0.2 + (H - 0.2) / 2, -D / 2 + 0.11, 0.05)
    const n = Math.max(1, Math.round((W - arm * 2) / 0.7))
    const each = (W - arm * 2) / n
    for (let i = 0; i < n; i += 1) {
      const x = (i - (n - 1) / 2) * each
      t.box(each - 0.01, 0.15, D - 0.24, seat, x, z1 + 0.35, 0.1, 0.045)
      t.box(each - 0.02, H * 0.5, 0.15, seat, x, z1 + H * 0.72, -D / 2 + 0.25, 0.05).rotation.x = -0.16
    }
  },
  childChair(t) {
    const wood = t.look('all', ['wood'], 'painted')
    const { W, D, z1 } = t
    const sit = z1 + t.H * 0.6
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) t.pipe([[x * W * 0.32, z < 0 ? t.z2 : sit + 0.16, z * D * 0.26], [x * W * 0.46, z1, z * D * 0.46]], 0.016, wood, 4)
      t.box(0.02, 0.03, D * 0.76, wood, x * W * 0.42, z1 + 0.18, 0, 0.004)
    }
    t.box(W * 0.68, 0.025, D * 0.58, wood, 0, sit, 0, 0.006)
    for (let i = 0; i < 3; i += 1) t.box(W * 0.64, 0.045, 0.016, wood, 0, sit + 0.1 + i * (t.z2 - sit - 0.12) / 2, -D * 0.27, 0.004)
    t.box(W * 0.74, 0.02, D * 0.3, wood, 0, sit + 0.17, D * 0.32, 0.008)
    t.box(W * 0.74, 0.02, 0.05, wood, 0, z1 + t.H * 0.32, D * 0.36, 0.004)
  },
  parasol(t) {
    const cloth = t.look('cloth', ['satin', t.accent])
    const r = Math.min(t.W, t.D) / 2
    const up = t.z2 - r * 0.42
    t.can(0.022, 0.022, t.H - 0.03, ['wood'], 0, (t.z1 + t.z2) / 2, 0, 10)
    t.can(0.26, 0.28, 0.07, ['matte', 0x55585c], 0, t.z1 + 0.035, 0, 24)
    const g = new THREE.ConeGeometry(r, r * 0.42, 8, 1, true)
    const under = g.clone()
    const at = under.index.array
    for (let i = 0; i < at.length; i += 3) [at[i], at[i + 1]] = [at[i + 1], at[i]]
    under.computeVertexNormals()
    for (const one of [g.toNonIndexed(), under]) { if (one !== under) one.computeVertexNormals(); t.mesh(one, cloth[0], cloth[1], 0, up + r * 0.21 - (one === under ? 0.006 : 0), 0) }
    for (let i = 0; i < 8; i += 1) { const a = i * Math.PI / 4; t.pipe([[0, up + r * 0.36, 0], [Math.sin(a) * r * 0.98, up - 0.004, Math.cos(a) * r * 0.98]], 0.006, ['wood'], 2) }
  },
  patioHeater(t) {
    const r = Math.min(t.W, t.D) / 2
    t.can(r * 0.72, r * 0.8, t.H * 0.34, STEEL, 0, t.z1 + t.H * 0.17, 0, 24)
    t.can(0.025, 0.025, t.H * 0.5, METAL, 0, t.z1 + t.H * 0.58, 0, 12)
    t.can(r * 0.34, r * 0.26, t.H * 0.11, glow(0xff8a3c), 0, t.z2 - t.H * 0.1, 0, 20)
    t.can(r * 0.12, r * 1.0, 0.07, STEEL, 0, t.z2 - 0.035, 0, 32)
    t.glow(0, t.z2 - t.H * 0.1, 0, 0.9, 0xff8a3c, 0.5)
    t.light(0, t.z2 - t.H * 0.15, 0, 0xff9a55, 1.2, 3)
  },
}
