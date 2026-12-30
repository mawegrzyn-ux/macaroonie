// A group's own logo and pictures on a wall, in 3D (kinds.js, whose tools these draw with).

const PAPER = ['matte', 0xd9d4c9]

export const SIGNS = {
  /** A picture that fills its frame: what doesn't fit is cut off, evenly. */
  picture(t) {
    const look = t.look('frame', ['satin', 0x26262b], 'painted')
    const mid = (t.z1 + t.z2) / 2
    const edge = Math.min(0.03, t.W * 0.08, t.H * 0.08)
    t.box(t.W - edge, t.H - edge, t.D * 0.5, PAPER, 0, mid, -t.D * 0.25, 0)
    for (const s of [-1, 1]) {
      t.box(t.W, edge, t.D, look, 0, mid + s * (t.H - edge) / 2, 0, 0.003)
      t.box(edge, t.H - edge * 2, t.D, look, s * (t.W - edge) / 2, mid, 0, 0.003)
    }
    const p = t.picture(t.o.image)
    if (!p) return
    const [w, h] = [t.W - edge * 1.8, t.H - edge * 1.8]
    const shape = w / h
    t.plane(p.plain, w, h, 0, mid, 0.002, shape > p.shape ? [1, p.shape / shape] : [shape / p.shape, 1])
  },
  /** Tubes from a picture (shared/scene/neon.js): on, with their light on the wall behind them, or off. */
  neonPicture(t) {
    const mid = (t.z1 + t.z2) / 2
    const dyed = t.o.look?.all
    const p = t.neon(t.o.image, dyed == null ? null : dyed, !!t.o.off)
    if (!p) { t.box(t.W, t.H, 0.012, ['satin', 0x3a3a40], 0, mid, 0, 0); return }
    if (p.halo) t.plane(p.halo, t.W + p.round * Math.max(t.W, t.H) * 2, t.H + p.round * Math.max(t.W, t.H) * 2, 0, mid, -t.D / 2 + 0.008)
    t.plane(p.tubes, t.W, t.H, 0, mid, t.D * 0.2)
    if (p.halo) t.light(0, mid, 0.35, p.colour, Math.min(0.8, 0.3 + t.W * 0.2), 2.4)
  },
  /** The logo as large as fits, with nothing behind it; a plain board until there is one. */
  logo(t) {
    const mid = (t.z1 + t.z2) / 2
    const p = t.picture(t.o.image)
    if (!p) { t.box(t.W, t.H, t.D * 0.6, PAPER, 0, mid, -t.D * 0.2, 0.01); return }
    const w = Math.min(t.W, t.H * p.shape)
    t.plane(t.o.lit ? p.lit : p.plain, w, w / p.shape, 0, mid, t.D * 0.3)
    if (t.o.lit) t.glow(0, mid, t.D, Math.max(w, w / p.shape) * 1.3, 0xfff0dc, 0.1)
  },
}
