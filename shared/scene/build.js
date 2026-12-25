// What a restaurant scene is made of (docs/RESTAURANT_SCENE.md): a floor plan
// (rooms, walls and equipment, in millimetres as a drawing gives them) drawn
// with iso.js. One builder per kind of equipment; a kind without one is drawn
// as a plain box, so a plan never fails to show. `buildScene()` also gives
// back where every screen hangs, for the page to lay the real ones over.

import { makeView, makeCanvas, darker, lighter, FACE, seen } from './iso.js'

export const COLORS = {
  steel: 0xb9c2c9, steelDark: 0x87929d, black: 0x2c2d3a, bezel: 0x23242f, white: 0xf0ede2, cream: 0xe7dfca,
  wood: 0xc08f58, woodDark: 0x8d6238, green: 0x1f7a4c, greenDark: 0x145437, red: 0xd2493a, amber: 0xf2a93b,
  glass: 0x7fb4c4, blue: 0x3f6fb0, rubber: 0x3b3c4a, brick: 0xa85a44, card: 0xc9a06a,
}

// ── Surfaces (metres in, colour out) ────────────────────────────
const cell = (v, size) => ((v % size) + size) % size
/** A steady number from 0 to 1 for a tile, so each differs a little. */
const speck = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) }

const tiles = (color, size, line, vary = 0.08) => (x, y) => {
  if (cell(x, size) < 0.05 || cell(y, size) < 0.05) return line
  return darker(color, speck(Math.floor(x / size), Math.floor(y / size)) * vary)
}
const planks = (color, wide = 0.2, long = 1.6) => (x, y) => {
  const row = Math.floor(y / wide)
  if (cell(y, wide) < 0.05 || cell(x + row * 0.63, long) < 0.05) return darker(color, 0.22)
  return darker(color, speck(row, Math.floor((x + row * 0.63) / long)) * 0.14)
}
export const FLOORS = {
  kitchen: tiles(0x9aa3a6, 0.45, 0x858f94),
  stone: tiles(0xc9bda4, 0.75, 0xb9ac92, 0.06),
  wood: planks(COLORS.wood),
  green: tiles(0x2f8a58, 0.75, 0x287a4d, 0.06),
  dark: tiles(0x5a5a66, 0.6, 0x4f4f5b, 0.06),
}
export const WALLS = {
  tile: (s, t) => (cell(s, 0.4) < 0.05 || cell(t, 0.25) < 0.05 ? 0xcfcbbd : COLORS.white),
  green: (s, t) => (cell(s, 0.3) < 0.05 || cell(t, 0.3) < 0.05 ? 0x1b6b42 : COLORS.green),
  panel: s => (cell(s, 1.1) < 0.05 ? 0xc6cbd0 : 0xdde1e3),
  dark: 0x3a3b4b,
  cream: COLORS.cream,
  brick: (s, t) => {
    const row = Math.floor(t / 0.16)
    return cell(t, 0.16) < 0.05 || cell(s + (row % 2) * 0.17, 0.34) < 0.05 ? 0x8a4a3a : darker(COLORS.brick, speck(row, Math.floor((s + (row % 2) * 0.17) / 0.34)) * 0.16)
  },
}
const pick = (table, name, other) => (Object.hasOwn(table, name) ? table[name] : table[other])

// ── A thing's own frame ─────────────────────────────────────────
const M = 0.001
const WAYS = { south: 0, east: 90, north: 180, west: -90 }
export const degreesOf = faces => (typeof faces === 'number' ? faces : WAYS[faces] ?? 0)

/** Middle, size [along its front, front to back] and direction of an item, in metres. */
export function frameOf(item) {
  const deg = degreesOf(item.faces)
  const r = deg * Math.PI / 180
  // `n` is the way its front looks, `r` to the right along the front as someone facing it sees it.
  const n = [Math.sin(r), Math.cos(r)]
  const right = [Math.cos(r), -Math.sin(r)]
  if (item.at) {
    const [x1, y1, x2, y2] = item.at.map(v => v * M)
    const across = Math.abs(n[1]) > 0.7
    return { mid: [(x1 + x2) / 2, (y1 + y2) / 2], size: across ? [x2 - x1, y2 - y1] : [y2 - y1, x2 - x1], n, right }
  }
  if (item.spot) return { mid: item.spot.map(v => v * M), size: item.size.map(v => v * M), n, right }
  const pts = item.outline.map(p => p.map(v => v * M))
  const mid = [0, 1].map(k => (Math.min(...pts.map(p => p[k])) + Math.max(...pts.map(p => p[k]))) / 2)
  return { mid, size: [0, 1].map(k => Math.max(...pts.map(p => p[k])) - Math.min(...pts.map(p => p[k]))), n, right, outline: pts }
}

/** The corners an item covers on the floor. */
export function footprintOf(item) {
  const f = frameOf(item)
  if (f.outline) return f.outline
  return corners(f, [-f.size[0] / 2, f.size[0] / 2], [-f.size[1] / 2, f.size[1] / 2])
}
const place = ({ mid, n, right }, across, out) => [mid[0] + right[0] * across + n[0] * out, mid[1] + right[1] * across + n[1] * out]
const corners = (f, [a1, a2], [d1, d2]) => [place(f, a1, d2), place(f, a2, d2), place(f, a2, d1), place(f, a1, d1)]
const round = (f, across, out, r, n = 14) => Array.from({ length: n }, (_, i) => {
  const [cx, cy] = place(f, across, out)
  return [cx + Math.cos(i / n * Math.PI * 2) * r, cy + Math.sin(i / n * Math.PI * 2) * r]
})

function tools(canvas, item, id, screens, owners) {
  const f = frameOf(item)
  const [z1, z2] = (item.z || [0, 900]).map(v => v * M)
  const [W, D] = f.size
  const t = {
    f, W, D, z1, z2, H: z2 - z1, o: item.options || {},
    /** A box in the item's frame: along its front, up from the floor, and out from its middle. */
    box: (a, z, d, look) => canvas.prism(corners(f, a, d), z, typeof look === 'object' ? look : { top: look }, id),
    can: (a, d, r, z, look) => canvas.prism(round(f, a, d, r), z, typeof look === 'object' ? look : { top: look }, id),
    /** Something flat on the front, `out` from the middle: painted (metres along, metres down). */
    front: (a, [lo, hi], out, paint) => {
      if (!seen(...f.n)) return
      const o = place(f, a[0], out)
      canvas.quad([o[0], o[1], hi], [f.right[0] * (a[1] - a[0]), f.right[1] * (a[1] - a[0]), 0], [0, 0, lo - hi], paint, id, FACE.flat, 0.004)
    },
    /** A real screen's place on the front: drawn dark, and told to the page. */
    screen: (key, a, [lo, hi], out, extra = {}) => {
      const o = place(f, a[0], out)
      const flat = { o: [o[0], o[1], hi], u: [f.right[0] * (a[1] - a[0]), f.right[1] * (a[1] - a[0]), 0], v: [0, 0, lo - hi] }
      const faces = seen(...f.n)
      // An owner number of its own: the page then knows which of its pixels something else covers.
      owners.push({ ...item, screen: item.id + (key ? ':' + key : '') })
      const own = owners.length - 1
      if (faces) canvas.quad(flat.o, flat.u, flat.v, extra.paint ?? 0x15161f, own, FACE.flat, 0.004)
      screens.push({ key: item.id + (key ? ':' + key : ''), item: item.id, kind: item.kind, name: item.name || '', owner: own, seen: faces, wide: a[1] - a[0], tall: hi - lo, ...flat, })
    },
  }
  return t
}

const steel = (s, h) => (h < 0.06 ? 0xd7dde1 : COLORS.steel)
/** Doors or drawers across a front: `n` of them with a handle each. */
const doors = (color, n, W, { rows = 1, H = 0.8, handle = 0x6b7480 } = {}) => (s, h) => {
  const w = W / n
  const r = H / rows
  if (cell(s, w) < 0.05 || cell(h, r) < 0.05) return darker(color, 0.3)
  if (rows > 1 ? Math.abs(cell(h, r) - 0.12) < 0.03 && Math.abs(cell(s, w) - w / 2) < w * 0.28 : cell(s, w) > w - 0.12 && cell(h, r) > 0.12 && cell(h, r) < 0.4) return handle
  return color
}

// ── One builder per kind ────────────────────────────────────────
const KINDS = {
  counter(t, { canvas, id, item, theme }) {
    const pts = t.f.outline || corners(t.f, [-t.W / 2, t.W / 2], [-t.D / 2, t.D / 2])
    canvas.prism(pts, [0, t.z2 - 0.06], { top: theme.accent, side: s => (cell(s, 0.14) < 0.05 ? darker(theme.accent, 0.25) : theme.accent) }, id)
    canvas.prism(pts, [t.z2 - 0.06, t.z2], { top: item.options?.top ?? COLORS.white }, id)
  },
  till(t) {
    // Its big screen looks at the staff, a small one at the guest.
    t.box([-0.06, 0.06], [t.z1, t.z1 + 0.2], [-0.06, 0.06], COLORS.bezel)
    t.box([-0.2, 0.2], [t.z1 + 0.1, t.z1 + 0.42], [0, 0.05], COLORS.bezel)
    const back = { ...t.f, n: t.f.n.map(v => -v), right: t.f.right.map(v => -v) }
    if (seen(...back.n)) t.box([-0.11, 0.11], [t.z1 + 0.17, t.z1 + 0.36], [-0.05, 0], 0x2f9e8f)
    t.box([0.26, 0.4], [t.z1, t.z1 + 0.08], [-0.2, 0.02], COLORS.black) // the card machine
  },
  kiosk(t) {
    t.box([-0.26, 0.26], [t.z1, t.z1 + 0.05], [-0.25, 0.25], COLORS.black)
    t.box([-t.W / 2, t.W / 2], [t.z1 + 0.05, t.z2], [-0.08, 0.08], { top: COLORS.white, side: COLORS.white })
    t.screen('', [-t.W / 2 + 0.05, t.W / 2 - 0.05], [t.z1 + 0.85, t.z2 - 0.07], 0.085, { paint: 0x2f9e8f })
  },
  menuScreens(t) {
    const n = t.o.count || 3
    const w = t.W / n
    for (let i = 0; i < n; i += 1) {
      const a = [-t.W / 2 + i * w + 0.012, -t.W / 2 + (i + 1) * w - 0.012]
      t.box(a, [t.z1, t.z2], [-0.05, 0.03], COLORS.bezel)
      t.screen(String(i + 1), [a[0] + 0.02, a[1] - 0.02], [t.z1 + 0.02, t.z2 - 0.02], 0.035)
    }
  },
  statusScreen(t) {
    t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-0.03, 0.03], COLORS.bezel)
    t.screen('', [-t.W / 2 + 0.02, t.W / 2 - 0.02], [t.z1 + 0.02, t.z2 - 0.02], 0.035)
  },
  screen(t) {
    // A kitchen screen on its arm.
    t.box([-0.03, 0.03], [t.z1 - 0.12, t.z2], [-0.1, -0.05], COLORS.steelDark)
    t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-0.05, 0.02], COLORS.bezel)
    t.screen('', [-t.W / 2 + 0.015, t.W / 2 - 0.015], [t.z1 + 0.015, t.z2 - 0.015], 0.026)
  },
  fryer(t) {
    t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.steel, side: steel })
    const n = Math.max(1, Math.round(t.W / 0.45))
    const w = t.W / n
    for (let i = 0; i < n; i += 1) {
      const a = -t.W / 2 + i * w
      t.box([a + 0.05, a + w - 0.05], [t.z2 - 0.01, t.z2 + 0.008], [-t.D * 0.3, t.D * 0.32], { top: 0xc98a2b })
      t.box([a + 0.09, a + w - 0.09], [t.z2, t.z2 + 0.06], [-t.D * 0.24, t.D * 0.18], { top: 0xdaa84a, side: COLORS.steelDark })
      t.box([a + w / 2 - 0.02, a + w / 2 + 0.02], [t.z2 + 0.03, t.z2 + 0.07], [t.D * 0.18, t.D * 0.52], COLORS.black)
      t.front([a + 0.04, a + w - 0.04], [0.12, 0.62], t.D / 2, (s, h) => (h < 0.05 ? 0x6b7480 : 0xa5afb8))
      t.front([a + w / 2 - 0.05, a + w / 2 + 0.05], [0.7, 0.78], t.D / 2, COLORS.red)
    }
    t.box([-t.W / 2, t.W / 2], [t.z2, t.z2 + 0.3], [-t.D / 2, -t.D / 2 + 0.06], COLORS.steel)
  },
  hood(t) {
    t.box([-t.W / 2, t.W / 2], [t.z1, t.z1 + 0.2], [-t.D / 2, t.D / 2], { top: COLORS.steel, side: steel })
    t.box([-t.W / 2, t.W / 2], [t.z1 + 0.2, t.z2], [-t.D / 2, 0.1], { top: 0xaab4bc, side: 0xa3aeb7 })
    for (let a = -t.W / 2 + 0.3; a < t.W / 2; a += 0.7) t.front([a, a + 0.28], [t.z1 + 0.05, t.z1 + 0.12], t.D / 2, COLORS.amber)
  },
  sauceTable(t) {
    t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.steel, side: doors(COLORS.steel, Math.max(2, Math.round(t.W / 0.5)), t.W) })
    const pots = [0xd2493a, 0xe9a23b, 0x7d3b23, 0xf0d9a0, 0x9bb74a, 0xb5342a]
    const n = Math.floor(t.W / 0.3)
    for (let i = 0; i < n; i += 1) {
      const a = -t.W / 2 + 0.15 + i * 0.3
      t.box([a - 0.1, a + 0.1], [t.z2, t.z2 + 0.05], [-0.3, -0.08], { top: pots[i % pots.length], side: COLORS.steelDark })
    }
    for (let a = -t.W / 2 + 0.4; a < t.W / 2 - 0.2; a += 0.75) t.can(a, 0.16, 0.13, [t.z2, t.z2 + 0.06], { top: COLORS.white, side: 0xcfd6da })
  },
  drawerBench(t) {
    t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.steel, side: doors(COLORS.steel, Math.max(1, Math.round(t.W / 0.7)), t.W, { rows: 2, H: t.z2 }) })
  },
  fridge(t) {
    t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.steel, side: COLORS.steel })
    t.front([-t.W / 2 + 0.04, t.W / 2 - 0.04], [0.1, t.z2 - 0.16], t.D / 2, s => (s > t.W - 0.2 && s < t.W - 0.14 ? 0x6b7480 : 0xcbd3d8))
    t.front([-0.12, 0.12], [t.z2 - 0.12, t.z2 - 0.05], t.D / 2, 0x6ad08f)
  },
  bottleFridge(t) {
    const bottles = [COLORS.red, COLORS.amber, 0x6ab7d8, COLORS.green, 0xe6e2d2]
    t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], COLORS.black)
    t.front([-t.W / 2 + 0.05, t.W / 2 - 0.05], [0.25, t.z2 - 0.2], t.D / 2, (s, h) => {
      if (cell(h, 0.3) > 0.25) return 0xdfe7ea
      return cell(s, 0.1) < 0.02 || cell(h, 0.3) < 0.05 ? 0x4f6f7d : bottles[Math.floor(h / 0.3 + 2) % 5]
    })
    t.front([-t.W / 2 + 0.05, t.W / 2 - 0.05], [t.z2 - 0.16, t.z2 - 0.04], t.D / 2, COLORS.red)
  },
  fryBin(t) {
    t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], { top: 0xe7b44e, side: steel })
    t.box([-t.W / 2, t.W / 2], [t.z2, t.z2 + 0.5], [-t.D / 2, -t.D / 2 + 0.08], COLORS.steel)
    t.front([-t.W / 2 + 0.05, t.W / 2 - 0.05], [t.z2 + 0.34, t.z2 + 0.42], -t.D / 2 + 0.08, COLORS.amber)
  },
  doubleShelf(t) {
    for (const z of [t.z1, t.z2 - 0.04]) t.box([-t.W / 2, t.W / 2], [z, z + 0.04], [-t.D / 2, t.D / 2], COLORS.steel)
    for (let a = -t.W / 2 + 0.16; a < t.W / 2 - 0.1; a += 0.34) t.box([a, a + 0.22], [t.z1 + 0.04, t.z1 + 0.2], [-0.1, 0.12], speck(a, 1) > 0.5 ? COLORS.card : COLORS.white)
  },
  wallShelf(t) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], COLORS.steel) },
  rack(t) {
    for (const z of [0.15, 0.7, 1.25, t.z2 - 0.04]) {
      t.box([-t.W / 2, t.W / 2], [z, z + 0.04], [-t.D / 2, t.D / 2], COLORS.steelDark)
      if (z < 1.5) for (let a = -t.W / 2 + 0.08; a < t.W / 2 - 0.2; a += 0.36) t.box([a, a + 0.28], [z + 0.04, z + 0.3], [-t.D / 2 + 0.05, t.D / 2 - 0.05], speck(a, z) > 0.4 ? COLORS.card : 0xa8c6d1)
    }
    for (const a of [-t.W / 2, t.W / 2 - 0.04]) t.box([a, a + 0.04], [0, t.z2], [t.D / 2 - 0.04, t.D / 2], COLORS.steelDark)
  },
  heatedShelf(t) {
    for (const z of [t.z1 + 0.3, t.z2 - 0.06]) t.box([-t.W / 2, t.W / 2], [z, z + 0.05], [-t.D / 2, t.D / 2], COLORS.steel)
    for (let a = -t.W / 2 + 0.2; a < t.W / 2 - 0.2; a += 0.42) t.box([a, a + 0.24], [t.z1 + 0.35, t.z1 + 0.55], [-0.1, 0.1], { top: 0xe9dcc0, side: COLORS.card })
    for (const a of [-t.W / 2, t.W / 2 - 0.05]) t.box([a, a + 0.05], [t.z1, t.z2], [-0.03, 0.03], COLORS.steelDark)
  },
  drawerWarmer(t) {
    t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.steel, side: doors(0xaab4bc, 1, t.W, { rows: 5, H: t.z2 }) })
  },
  sinkTable(t) {
    t.box([-t.W / 2, t.W / 2], [0.1, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.steel, side: steel })
    const n = t.o.bowls?.length || Math.max(1, Math.round(t.W / 1.2))
    for (let i = 0; i < n; i += 1) {
      const a = -t.W / 2 + (i + 0.5) * t.W / n
      t.box([a - 0.25, a + 0.25], [t.z2, t.z2 + 0.006], [-0.2, 0.22], { top: 0x76828d })
      t.box([a - 0.02, a + 0.02], [t.z2, t.z2 + 0.32], [-t.D / 2 + 0.04, -t.D / 2 + 0.08], COLORS.steelDark)
    }
  },
  dishwasher(t) {
    t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], COLORS.steel)
    t.front([-t.W / 2 + 0.06, t.W / 2 - 0.06], [0.12, t.z2 - 0.18], t.D / 2, 0x9aa5ae)
    t.front([-0.1, 0.1], [t.z2 - 0.12, t.z2 - 0.05], t.D / 2, 0x6ad08f)
  },
  roundBin(t) { t.can(0, 0, Math.min(t.W, t.D) / 2, [0, t.z2], { top: COLORS.black, side: 0x4b4d5d }) },
  pedalBin(t) { t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.black, side: 0x55586a }) },
  roundWarmer(t) { t.can(0, 0, t.W / 2, [t.z1, t.z2], { top: 0x7d3b23, side: COLORS.steel }) },
  roundTable(t) {
    t.can(0, 0, 0.2, [t.z1, t.z1 + 0.04], COLORS.black)
    t.can(0, 0, 0.05, [t.z1, t.z2 - 0.05], COLORS.black)
    t.can(0, 0, t.W / 2, [t.z2 - 0.06, t.z2], { top: COLORS.wood, side: COLORS.woodDark })
  },
  slatStool(t) { t.can(0, 0, t.W / 2, [t.z1, t.z2], { top: COLORS.wood, side: COLORS.woodDark }) },
  windowBench(t, { canvas, id }) { canvas.prism(footprint(t), [t.z1, t.z2], { top: COLORS.wood, side: COLORS.woodDark }, id) },
  ringBench(t, { theme }) {
    t.can(0, 0, t.W / 2, [t.z1, t.z2], { top: theme.accent, side: darker(theme.accent, 0.2) })
    t.can(0, 0, t.W / 2 - 0.55, [t.z2, t.z2 + 0.02], { top: darker(theme.accent, 0.35) })
  },
  paintedColumn(t, { theme }) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.cream, side: (s, h) => (cell(h + s, 0.7) < 0.35 ? theme.accent : COLORS.cream) }) },
  plainColumn(t) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], COLORS.cream) },
  cabinet(t) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.white, side: doors(0xd9d2bf, 2, t.W) }) },
  shakeMachine(t) {
    t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], COLORS.white)
    t.front([-0.13, 0.13], [t.z1 + 0.42, t.z2 - 0.08], t.D / 2, 0xe889a6)
    t.front([-0.13, 0.13], [t.z1 + 0.05, t.z1 + 0.34], t.D / 2, COLORS.black)
  },
  drinksMachine(t) {
    t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], COLORS.black)
    t.front([-t.W / 2 + 0.05, t.W / 2 - 0.05], [t.z1 + 0.35, t.z2 - 0.05], t.D / 2, COLORS.red)
  },
  drinksTower(t) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], COLORS.steel) },
  cashMachine(t) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.black, side: 0x4b4d5d }); t.front([-0.2, 0.2], [t.z2 - 0.22, t.z2 - 0.1], t.D / 2, 0x6ad08f) },
  liftWall(t) {
    t.box([-t.W / 2, t.W / 2], [0, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.steelDark, side: COLORS.steel })
    for (const a of [-t.W / 4, t.W / 4]) t.front([a - 0.3, a + 0.3], [0.5, Math.min(t.z2 - 0.1, 1.5)], t.D / 2, (s, h) => (Math.abs(h - 0.5) < 0.03 ? 0x5e6873 : 0x8f9aa4))
  },
  plainDoor(t) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.steelDark, side: 0x9fabb4 }); t.front([t.W / 2 - 0.16, t.W / 2 - 0.08], [0.95, 1.1], t.D / 2, COLORS.black) },
  mat(t, { canvas, id }) { canvas.level(footprint(t), t.z2, (x, y) => (cell(x + y, 0.2) < 0.1 ? 0x4a4b5a : 0x555768), id, FACE.floor) },
  drain(t, { canvas, id }) { canvas.level(footprint(t), t.z2, (x, y) => (cell(y, 0.12) < 0.06 ? 0x4d565e : 0x8a959d), id, FACE.floor) },
  wallSign(t) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], { top: COLORS.cream, side: COLORS.cream }) },
  handBasin(t) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], { top: 0x76828d, side: COLORS.steel }) },
  /** A low panel at the pass, or anything flat a plan wants in the group's colour. */
  accentPanel(t, { theme }) { t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], { top: theme.accent, side: s => (cell(s, 0.16) < 0.06 ? darker(theme.accent, 0.25) : theme.accent) }) },
}
KINDS.sinkBench = KINDS.sinkTable
const footprint = t => t.f.outline || corners(t.f, [-t.W / 2, t.W / 2], [-t.D / 2, t.D / 2])
export const KIND_NAMES = Object.keys(KINDS)

const plain = t => t.box([-t.W / 2, t.W / 2], [t.z1, t.z2], [-t.D / 2, t.D / 2], COLORS.steel)

/**
 * Draws a plan. Returns the canvas (iso.js), its view, the item behind each
 * owner number (for finding what was tapped) and the screens in it.
 */
export function buildScene(plan, { a = 20 } = {}) {
  const theme = { accent: plan.accent ?? COLORS.green }
  const box = plan.view.map(v => v * M)
  const view = makeView({ box, high: plan.high || 3, a })
  const canvas = makeCanvas(view)
  const screens = []
  const owners = [null]

  // The floors, then what stands on them, then the walls behind.
  for (const room of plan.rooms || []) {
    const pts = room.outline.map(p => p.map(v => v * M))
    canvas.prism(pts, [-0.22, room.z ? room.z * M : 0], { top: 0x4c4a5e, side: 0x5d5a72 }, 0)
    canvas.level(pts, (room.z || 0) * M + 0.001, pick(FLOORS, room.floor, 'stone'), 0, FACE.floor)
    // The far part of every floor is a little darker, in dots: the corner nearest the eye is lit.
    for (const zone of room.zones || []) canvas.level(zone.outline.map(p => p.map(v => v * M)), (room.z || 0) * M + 0.002, pick(FLOORS, zone.floor, 'green'), 0, FACE.floor)
  }
  const solid = (plan.items || []).filter(i => i.solid !== false)
  for (const item of solid) canvas.shadow(footprintOf(item), Math.min(0.55, ((item.z?.[1] ?? 900) * M) * 0.35))

  for (const wall of plan.walls || []) {
    const [p, q] = wall.line.map(pt => pt.map(v => v * M))
    const [ex, ey] = [q[0] - p[0], q[1] - p[1]]
    const len = Math.hypot(ex, ey)
    // The inside is on the right of the line as it is walked on the sheet (y down).
    const [nx, ny] = [-ey / len, ex / len]
    const [lo, hi] = (wall.z || [0, 2600]).map(v => v * M)
    const thick = (wall.thick || 100) * M
    const foot = [p, q, [q[0] - nx * thick, q[1] - ny * thick], [p[0] - nx * thick, p[1] - ny * thick]]
    const finish = pick(WALLS, wall.finish, 'cream')
    owners.push({ id: wall.id || 'wall', wall: true })
    canvas.prism(foot, [lo, hi], { top: 0x4a4860, side: typeof finish === 'function' ? (s, t) => finish(s, hi - lo - t) : finish }, owners.length - 1)
  }
  for (const item of plan.items || []) {
    owners.push(item)
    const id = owners.length - 1
    const t = tools(canvas, item, id, screens, owners)
    ;(Object.hasOwn(KINDS, item.kind) ? KINDS[item.kind] : plain)(t, { canvas, id, item, theme })
  }
  canvas.edges()
  return { view, canvas, owners, screens }
}

/** The item under a pixel of the picture, or null. */
export function itemAt(scene, px, py) {
  const { canvas, owners } = scene
  if (px < 0 || py < 0 || px >= canvas.w || py >= canvas.h) return null
  const o = owners[canvas.owner[Math.floor(py) * canvas.w + Math.floor(px)]]
  return o && !o.wall ? o : null
}

/**
 * The picture's own pixels that hide part of these screens (a till in front
 * of a menu board), as RGBA, to go over the real screens laid on the picture.
 */
export function coverOf(scene, screens, out = new Uint8ClampedArray(scene.view.w * scene.view.h * 4)) {
  const { view, canvas } = scene
  // One real screen never covers another: they hang side by side.
  const real = new Set(screens.map(s => s.owner))
  for (const s of screens) {
    const [p, q, r] = [s.o, s.o.map((v, i) => v + s.u[i]), s.o.map((v, i) => v + s.v[i])].map(c => view.at(...c))
    const [ux, uy, vx, vy] = [q[0] - p[0], q[1] - p[1], r[0] - p[0], r[1] - p[1]]
    const det = ux * vy - uy * vx
    const xs = [p[0], q[0], r[0], q[0] + vx]
    const ys = [p[1], q[1], r[1], q[1] + vy]
    for (let y = Math.max(0, Math.floor(Math.min(...ys)) - 1); y <= Math.min(view.h - 1, Math.max(...ys) + 1); y += 1) {
      for (let x = Math.max(0, Math.floor(Math.min(...xs)) - 1); x <= Math.min(view.w - 1, Math.max(...xs) + 1); x += 1) {
        const [dx, dy] = [x + 0.5 - p[0], y + 0.5 - p[1]]
        const a = (dx * vy - dy * vx) / det
        const b = (ux * dy - uy * dx) / det
        // A pixel over the edge all round, so no sliver of the page behind shows.
        if (a < -0.1 || b < -0.1 || a > 1.1 || b > 1.1) continue
        const i = y * view.w + x
        const c = canvas.color[i]
        if (c < 0 || real.has(canvas.owner[i])) continue
        out[i * 4] = c >> 16; out[i * 4 + 1] = (c >> 8) & 255; out[i * 4 + 2] = c & 255; out[i * 4 + 3] = 255
      }
    }
  }
  return out
}
