// The restaurant scene's drawing engine (docs/RESTAURANT_SCENE.md): solid
// shapes given in metres, drawn as isometric pixel art into plain arrays, with
// a depth for every pixel. No browser in it, so it is tested in Node and a
// scene can be drawn to a file. Shapes may stand at any angle, which tiles
// can't, and the depth lets people walk behind and in front of things.
//
// A floor plan's own axes: x to the right, y down the sheet, z up. The scene
// is seen from the bottom left corner of the sheet, looking to the top right:
// what faces left (west) or down (south) is seen, and the walls on those two
// sides are cut away. Two pixels across for each pixel down, as pixel art is.

const UP = Math.sqrt(1.5) // a metre upwards against a metre along the floor's axis
const FLOOR = UP / 2 // how much nearer a metre towards the corner brings something
const NEAR_EPS = 1e-4

/** Which part of a thing a pixel shows: used for its edges. */
export const FACE = { none: 0, floor: 1, top: 2, side: 3, flat: 4 }

/**
 * The view of a piece of floor: box [x1, y1, x2, y2] in metres, `high` the
 * tallest thing in it, `a` the pixels a metre runs across.
 */
export function makeView({ box: [x1, y1, x2, y2], high = 3, a = 20, pad = 10 }) {
  const ox = pad - (x1 + y1) * a
  const oy = pad + high * UP * a - (y1 - x2) * a / 2
  return {
    a, ox, oy,
    w: Math.ceil((x2 - x1 + y2 - y1) * a + pad * 2),
    h: Math.ceil((x2 - x1 + y2 - y1) * a / 2 + high * UP * a + pad * 2),
    /** A place to its pixel (not rounded). */
    at: (x, y, z = 0) => [ox + (x + y) * a, oy + (y - x) * a / 2 - z * UP * a],
    /** How near the eye a place is; the bigger is drawn over the smaller. */
    near: (x, y, z = 0) => (y - x) * FLOOR + z / 2,
    /** The place at height z under a pixel. */
    floor(px, py, z = 0) {
      const sum = (px - ox) / a
      const diff = (py - oy + z * UP * a) * 2 / a
      return [(sum - diff) / 2, (sum + diff) / 2]
    },
  }
}

/** Does something facing along (nx, ny) on the plan show its face? */
export const seen = (nx, ny) => ny - nx > 1e-6

// ── Colours: 0xRRGGBB ───────────────────────────────────────────
export function mix(c, d, t) {
  const ch = s => Math.round(((c >> s) & 255) * (1 - t) + ((d >> s) & 255) * t)
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}
export const darker = (c, t) => mix(c, 0x1b1a33, t) // shadows lean to the dusk outside
export const lighter = (c, t) => mix(c, 0xfff6dc, t)

/** How a side is lit: the light comes over the viewer's left shoulder. */
export function shade(color, nx, ny) {
  const lit = (-nx * 0.94 + ny * 0.34 + 1) / 2 // 1 facing the light, 0 away from it
  return darker(color, 0.38 - lit * 0.3)
}

function insideOf(points, x, y) {
  let odd = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [ax, ay] = points[i]
    const [bx, by] = points[j]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd
  }
  return odd
}

/** Twice the area, positive when the points go clockwise on the sheet (y down). */
const turn = pts => pts.reduce((s, [x, y], i) => {
  const [u, v] = pts[(i + 1) % pts.length]
  return s + x * v - u * y
}, 0)

/** The canvas the scene is drawn into: colour, depth, whose it is and which face. */
export function makeCanvas(view) {
  const n = view.w * view.h
  const c = {
    view, w: view.w, h: view.h,
    color: new Int32Array(n).fill(-1),
    depth: new Float32Array(n).fill(-1e9),
    owner: new Uint16Array(n),
    face: new Uint8Array(n),
  }

  function put(i, depth, color, id, face) {
    c.depth[i] = depth
    c.color[i] = color
    c.owner[i] = id
    c.face[i] = face
  }

  /**
   * A flat piece from corner `o` along `u` and `v` (each [x, y, z] in metres).
   * `paint` is a colour, or (metres along u, metres along v, px, py) => a colour or -1.
   */
  c.quad = (o, u, v, paint, id = 0, face = FACE.flat, lift = 0) => {
    const [ax, ay] = view.at(...o)
    const [bx, by] = view.at(o[0] + u[0], o[1] + u[1], o[2] + u[2])
    const [dx, dy] = view.at(o[0] + v[0], o[1] + v[1], o[2] + v[2])
    const [ux, uy, vx, vy] = [bx - ax, by - ay, dx - ax, dy - ay]
    const det = ux * vy - uy * vx
    if (Math.abs(det) < 1e-6) return
    const nearO = view.near(...o) + lift
    const nearU = view.near(...u)
    const nearV = view.near(...v)
    const lu = Math.hypot(...u)
    const lv = Math.hypot(...v)
    const xs = [ax, bx, dx, bx + vx]
    const ys = [ay, by, dy, by + vy]
    const x0 = Math.max(0, Math.floor(Math.min(...xs)))
    const x1 = Math.min(c.w - 1, Math.ceil(Math.max(...xs)))
    const y0 = Math.max(0, Math.floor(Math.min(...ys)))
    const y1 = Math.min(c.h - 1, Math.ceil(Math.max(...ys)))
    for (let py = y0; py <= y1; py += 1) {
      for (let px = x0; px <= x1; px += 1) {
        const [qx, qy] = [px + 0.5 - ax, py + 0.5 - ay]
        const s = (qx * vy - qy * vx) / det
        const t = (ux * qy - uy * qx) / det
        if (s < 0 || t < 0 || s >= 1 || t >= 1) continue
        const i = py * c.w + px
        const d = nearO + s * nearU + t * nearV
        if (d <= c.depth[i] + NEAR_EPS) continue
        const color = typeof paint === 'function' ? paint(s * lu, t * lv, px, py) : paint
        if (color >= 0) put(i, d, color, id, face)
      }
    }
  }

  /** A level shape at height z: paint is a colour or (x, y, px, py) => a colour or -1. */
  c.level = (points, z, paint, id = 0, face = FACE.top) => {
    const at = points.map(([x, y]) => view.at(x, y, z))
    const x0 = Math.max(0, Math.floor(Math.min(...at.map(p => p[0]))))
    const x1 = Math.min(c.w - 1, Math.ceil(Math.max(...at.map(p => p[0]))))
    const y0 = Math.max(0, Math.floor(Math.min(...at.map(p => p[1]))))
    const y1 = Math.min(c.h - 1, Math.ceil(Math.max(...at.map(p => p[1]))))
    for (let py = y0; py <= y1; py += 1) {
      for (let px = x0; px <= x1; px += 1) {
        const [x, y] = view.floor(px + 0.5, py + 0.5, z)
        if (!insideOf(points, x, y)) continue
        const i = py * c.w + px
        const d = view.near(x, y, z)
        if (d <= c.depth[i] + NEAR_EPS) continue
        const color = typeof paint === 'function' ? paint(x, y, px, py) : paint
        if (color >= 0) put(i, d, color, id, face)
      }
    }
  }

  /** A solid with a flat top: `points` round its foot, from z1 to z2. `side` paints as quad's. */
  c.prism = (points, [z1, z2], { top, side = top }, id = 0) => {
    const way = Math.sign(turn(points)) || 1
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length]
      const [ex, ey] = [q[0] - p[0], q[1] - p[1]]
      const len = Math.hypot(ex, ey)
      if (len < 1e-6) return
      const [nx, ny] = [(ey / len) * way, (-ex / len) * way]
      if (!seen(nx, ny)) return
      const paint = typeof side === 'function' ? (s, t, px, py) => {
        const got = side(s, t, px, py)
        return got < 0 ? got : shade(got, nx, ny)
      } : shade(side, nx, ny)
      c.quad([p[0], p[1], z2], [ex, ey, 0], [0, 0, z1 - z2], paint, id, FACE.side)
    })
    c.level(points, z2, typeof top === 'function' ? top : lighter(top, 0.1), id, FACE.top)
  }

  /** A shadow on the floor beside a solid, away from the light, in a dotted dark. */
  c.shadow = (points, reach) => {
    const moved = points.map(([x, y]) => [x + reach, y - reach * 0.25])
    const hull = hullOf([...points, ...moved])
    const at = hull.map(([x, y]) => view.at(x, y, 0))
    const lim = (k, f) => f(...at.map(p => p[k]))
    for (let py = Math.max(0, Math.floor(lim(1, Math.min))); py <= Math.min(c.h - 1, lim(1, Math.max)); py += 1) {
      for (let px = Math.max(0, Math.floor(lim(0, Math.min))); px <= Math.min(c.w - 1, lim(0, Math.max)); px += 1) {
        const i = py * c.w + px
        if (c.face[i] !== FACE.floor || c.owner[i] === 0xffff) continue
        const [x, y] = view.floor(px + 0.5, py + 0.5)
        if (!insideOf(hull, x, y)) continue
        c.color[i] = darker(c.color[i], 0.3)
        c.owner[i] = 0xffff // darkened once, however many shadows meet
      }
    }
  }

  /** The finishing touches: a light line where a top turns down, a dark one where a thing ends. */
  c.edges = () => {
    const before = c.color.slice()
    const { w, h, depth, owner, face, color } = c
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = y * w + x
        if (before[i] < 0) continue
        const f = face[i]
        if (f === FACE.floor) continue
        const down = i + w
        if (f === FACE.top && owner[down] === owner[i] && face[down] === FACE.side) {
          color[i] = lighter(before[i], 0.35)
          continue
        }
        for (const j of [i - 1, i + 1, i - w, i + w]) {
          if (owner[j] !== owner[i] && depth[i] - depth[j] > 0.12) { color[i] = darker(before[i], 0.42); break }
        }
      }
    }
  }
  return c
}

/** The outside of a set of points. */
export function hullOf(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = list => {
    const out = []
    for (const q of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop()
      out.push(q)
    }
    return out.slice(0, -1)
  }
  return [...half(p), ...half(p.reverse())]
}

/** The canvas as RGBA bytes; what nothing was drawn on stays clear. */
export function toRgba(canvas, out = new Uint8ClampedArray(canvas.w * canvas.h * 4)) {
  for (let i = 0; i < canvas.color.length; i += 1) {
    const c = canvas.color[i]
    if (c < 0) { out[i * 4 + 3] = 0; continue }
    out[i * 4] = c >> 16
    out[i * 4 + 1] = (c >> 8) & 255
    out[i * 4 + 2] = c & 255
    out[i * 4 + 3] = 255
  }
  return out
}

/**
 * Where a flat screen in the scene lies on the picture, as a CSS matrix that
 * lays a page of w x h pixels exactly over it: `o` its top left corner, `u`
 * along its top and `v` down its side, in metres. This is what puts a real
 * screen, not a picture of one, on a wall.
 */
export function screenMatrix(view, { o, u, v }, w, h) {
  const [ox, oy] = view.at(...o)
  const [ux, uy] = view.at(o[0] + u[0], o[1] + u[1], o[2] + u[2])
  const [vx, vy] = view.at(o[0] + v[0], o[1] + v[1], o[2] + v[2])
  return [(ux - ox) / w, (uy - oy) / w, (vx - ox) / h, (vy - oy) / h, ox, oy]
}
