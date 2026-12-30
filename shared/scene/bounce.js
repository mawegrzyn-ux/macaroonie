// Light that bounces in the live restaurant's picture (docs/RESTAURANT_SCENE.md, How
// it is drawn): what falls on a red seat or a wooden wall colours what is beside it,
// and it is darker under a table and inside a cold room, as less light finds its way in.
//
// Worked out once for a plan, in plain numbers. The room is a grid of small cubes,
// each with its colour (fill). Lines go out from points all over the
// room until they meet a cube or leave through where the roof would be. From what
// they meet, which is lit by the sun, the lamps and by what bounced before, each
// point knows how much light comes to it and from where. The graphics chip only
// looks that up, so a picture costs next to nothing more. It takes a second or
// more, so a page has it done in a worker (admin's scene/three/lightWorker.js).
//
// x and z lie on the floor, y is up, all in metres.

/** The room as cubes `side` wide, between two corners. */
export function makeGrid(low, high, side) {
  const n = low.map((v, i) => Math.max(1, Math.ceil((high[i] - v) / side)))
  const all = n[0] * n[1] * n[2]
  const [full, area, colour, glow] = [new Uint8Array(all), new Float32Array(all), new Float32Array(all * 3), new Float32Array(all * 3)]
  return {
    low, side, n, full, area, colour, glow,
    /** Some of a surface: where, how much of it (square metres), its colour, and the light it gives by itself. */
    put(x, y, z, much, r, g, b, lit = 0) {
      const [i, j, k] = [Math.floor((x - low[0]) / side), Math.floor((y - low[1]) / side), Math.floor((z - low[2]) / side)]
      if (i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2]) return
      const c = i + n[0] * (j + n[1] * k)
      full[c] = 1
      area[c] += much
      const into = lit ? glow : colour
      const by = lit ? lit * much : much
      into[c * 3] += r * by
      into[c * 3 + 1] += g * by
      into[c * 3 + 2] += b * by
    },
  }
}

/**
 * Puts a surface in the grid. `piece`: { position, color, index (all lists of numbers, as a 3D shape has them; `color`
 * and `index` may be missing), matrix (16 numbers, column by column), colour: [r, g, b], lit: the light it gives by itself }.
 */
export function fill(grid, { position, color, index, matrix: m, colour, lit = 0 }) {
  const { side } = grid
  const step = side * 0.75
  const count = index ? index.length : position.length / 3
  const at = i => { const [x, y, z] = [position[i * 3], position[i * 3 + 1], position[i * 3 + 2]]; return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]] }
  for (let i = 0; i + 2 < count; i += 3) {
    const ia = index ? index[i] : i
    const [A, B, C] = [at(ia), at(index ? index[i + 1] : i + 1), at(index ? index[i + 2] : i + 2)]
    const [ux, uy, uz, vx, vy, vz] = [B[0] - A[0], B[1] - A[1], B[2] - A[2], C[0] - A[0], C[1] - A[1], C[2] - A[2]]
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const twice = Math.hypot(nx, ny, nz)
    if (!(twice > 2e-7)) continue
    const k = -side * 0.25 / twice // a little into what it is the surface of
    const n = Math.min(400, Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(C[0] - B[0], C[1] - B[1], C[2] - B[2])) / step)))
    const [r, g, b] = color ? [color[ia * 3] * colour[0], color[ia * 3 + 1] * colour[1], color[ia * 3 + 2] * colour[2]] : colour
    const each = twice / 2 / n / n
    for (let u = 0; u < n; u += 1) for (let v = 0; v < 2 * (n - u) - 1; v += 1) {
      const [p, q] = v % 2 ? [(u + 2 / 3) / n, ((v - 1) / 2 + 2 / 3) / n] : [(u + 1 / 3) / n, (v / 2 + 1 / 3) / n]
      grid.put(A[0] + ux * p + vx * q + nx * k, A[1] + uy * p + vy * q + ny * k, A[2] + uz * p + vz * q + nz * k, each, r, g, b, lit)
    }
  }
}

/** A number in the two bytes a graphics chip keeps it in, as a whole number. */
const [asFloat, asBits] = (() => { const f = new Float32Array(1); return [f, new Uint32Array(f.buffer)] })()
export function half(v) {
  asFloat[0] = v
  const bits = asBits[0]
  const sign = (bits >>> 16) & 0x8000
  const up = ((bits >>> 23) & 0xff) - 112
  if (up <= 0) return sign // too small to matter
  if (up >= 31) return sign | 0x7bff // as large as it gets
  return sign | (up << 10) | ((bits >>> 13) & 0x3ff)
}

/** `count` directions spread evenly all round. */
export function allRound(count) {
  const out = new Float32Array(count * 3)
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (i + 0.5) * 2 / count
    const [r, a] = [Math.sqrt(1 - y * y), i * 2.399963]
    out.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3)
  }
  return out
}

const AXIS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
const MOST = 0.82 // of the light that falls on it, the lightest thing gives back this much

/**
 * The light that comes to points all over the room, `apart` metres from each other (across, up).
 * `sun`: { to: the way to it, colour }. `lamps`: [{ at, colour, reach, drawn }], `drawn` when the picture
 * lights things with it anyway. `sky`: what comes in from outside: { level, up, under }, colours: level, what is
 * added straight from above, and from below.
 * Gives { n, low, size, light }: three times four numbers a point (red, green, blue), the light on
 * a surface there facing n being the first plus the other three times n.
 */
export function bounce(grid, { sun, lamps = [], sky, apart = [0.4, 0.4], rays = 96, times = 3 }) {
  const { low, side, n: [nx, ny, nz], full } = grid
  const cells = nx * ny * nz
  // The faces of cubes something can see.
  const faceOf = new Int32Array(cells * 6).fill(-1)
  const at = []
  const step = [1, -1, nx, -nx, nx * ny, -nx * ny]
  for (let c = 0, k = 0; k < nz; k += 1) for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1, c += 1) {
    if (!full[c]) continue
    const edge = [i === nx - 1, i === 0, j === ny - 1, j === 0, k === nz - 1, k === 0]
    for (let d = 0; d < 6; d += 1) if (!edge[d] && !full[c + step[d]]) { faceOf[c * 6 + d] = at.length / 5; at.push(c, d, i, j, k) }
  }
  const faces = at.length / 5
  const [back, own, out] = [0, 0, 0].map(() => new Float32Array(faces * 3)) // what it gives back of the light, what it gives by itself, and all it gives now

  // Along a line from cube to cube: the face it meets, or -1 when it leaves the room or has gone `far` metres.
  function meet(x, y, z, dx, dy, dz, far) {
    let [i, j, k] = [Math.floor((x - low[0]) / side), Math.floor((y - low[1]) / side), Math.floor((z - low[2]) / side)]
    const [sx, sy, sz] = [dx > 0 ? 1 : -1, dy > 0 ? 1 : -1, dz > 0 ? 1 : -1]
    const [ax, ay, az] = [side / Math.max(1e-6, Math.abs(dx)), side / Math.max(1e-6, Math.abs(dy)), side / Math.max(1e-6, Math.abs(dz))]
    let tx = Math.abs((low[0] + (i + (dx > 0 ? 1 : 0)) * side - x)) / Math.max(1e-6, Math.abs(dx))
    let ty = Math.abs((low[1] + (j + (dy > 0 ? 1 : 0)) * side - y)) / Math.max(1e-6, Math.abs(dy))
    let tz = Math.abs((low[2] + (k + (dz > 0 ? 1 : 0)) * side - z)) / Math.max(1e-6, Math.abs(dz))
    for (;;) {
      let d
      let t
      if (tx < ty && tx < tz) { t = tx; i += sx; tx += ax; d = dx > 0 ? 1 : 0; if (i < 0 || i >= nx) return -1 }
      else if (ty < tz) { t = ty; j += sy; ty += ay; d = dy > 0 ? 3 : 2; if (j < 0 || j >= ny) return -1 }
      else { t = tz; k += sz; tz += az; d = dz > 0 ? 5 : 4; if (k < 0 || k >= nz) return -1 }
      if (t > far) return -1
      const c = i + nx * (j + ny * k)
      if (full[c]) return faceOf[c * 6 + d]
    }
  }
  /** Nothing solid within `far` metres that way: a thin wall is a cube too. */
  function meetsNothing(x, y, z, [dx, dy, dz], far) {
    for (let t = side; t < far; t += side) if (full[Math.floor((x + dx * t - low[0]) / side) + nx * (Math.floor((y + dy * t - low[1]) / side) + ny * Math.floor((z + dz * t - low[2]) / side))]) return false
    return true
  }
  /** How much of a lamp's light comes `d` metres, as three.js has it. */
  const comes = (d, reach) => { const w = Math.max(0, 1 - (d / reach) ** 4); return w * w / Math.max(d * d, 0.04) }

  // What the sun and the lamps throw on each face.
  const first = new Float32Array(faces * 3)
  for (let f = 0; f < faces; f += 1) {
    const [c, d, i, j, k] = [at[f * 5], at[f * 5 + 1], at[f * 5 + 2], at[f * 5 + 3], at[f * 5 + 4]]
    const n = AXIS[d]
    const much = grid.area[c]
    for (let v = 0; v < 3; v += 1) {
      back[f * 3 + v] = Math.min(MOST, much ? grid.colour[c * 3 + v] / much : 0.5)
      own[f * 3 + v] = grid.glow[c * 3 + v] / Math.max(much, side * side * 4)
    }
    const [x, y, z] = [low[0] + (i + 0.5 + n[0] * 0.52) * side, low[1] + (j + 0.5 + n[1] * 0.52) * side, low[2] + (k + 0.5 + n[2] * 0.52) * side]
    const facing = n[0] * sun.to[0] + n[1] * sun.to[1] + n[2] * sun.to[2]
    if (facing > 0.02 && meet(x, y, z, ...sun.to, 1e9) < 0) for (let v = 0; v < 3; v += 1) first[f * 3 + v] += sun.colour[v] * facing
    for (const l of lamps) {
      const [dx, dy, dz] = [l.at[0] - x, l.at[1] - y, l.at[2] - z]
      const far = Math.hypot(dx, dy, dz)
      if (far > l.reach || far < 0.02) continue
      const cos = (n[0] * dx + n[1] * dy + n[2] * dz) / far
      if (cos <= 0 || meet(x, y, z, dx / far, dy / far, dz / far, far - side * 1.8) >= 0) continue
      const by = comes(far, l.reach) * cos
      for (let v = 0; v < 3; v += 1) first[f * 3 + v] += l.colour[v] * by
    }
  }
  for (let v = 0; v < faces * 3; v += 1) out[v] = own[v] + back[v] / Math.PI * first[v]

  // The points, and what each line from them meets: that stays the same however often light bounces.
  const wide = [apart[0], apart[1], apart[0]]
  const size = [nx, ny, nz].map(v => v * side)
  const n = size.map((v, i) => Math.max(2, Math.round(v / wide[i])))
  const gap = size.map((v, i) => v / n[i])
  const points = n[0] * n[1] * n[2]
  const dirs = allRound(rays)
  const met = new Int32Array(points * rays)
  const open = new Uint8Array(points)
  const place = (i, v) => low[v] + (i + 0.5) * gap[v]
  for (let p = 0, k = 0; k < n[2]; k += 1) for (let j = 0; j < n[1]; j += 1) for (let i = 0; i < n[0]; i += 1, p += 1) {
    const [x, y, z] = [place(i, 0), place(j, 1), place(k, 2)]
    if (full[Math.floor((x - low[0]) / side) + nx * (Math.floor((y - low[1]) / side) + ny * Math.floor((z - low[2]) / side))]) continue
    open[p] = 1
    for (let r = 0; r < rays; r += 1) met[p * rays + r] = meet(x, y, z, dirs[r * 3], dirs[r * 3 + 1], dirs[r * 3 + 2], 1e9)
  }
  const skies = Array.from({ length: rays }, (_, r) => { const y = dirs[r * 3 + 1]; return y > 0 ? sky.level.map((v, i) => v + sky.up[i] * y) : sky.under })
  // Lamps the picture has no light for shine on what is near the points themselves.
  const near = new Float32Array(points * 12)
  for (const l of lamps) if (!l.drawn) {
    for (let p = 0, k = 0; k < n[2]; k += 1) for (let j = 0; j < n[1]; j += 1) for (let i = 0; i < n[0]; i += 1, p += 1) {
      if (!open[p]) continue
      const [x, y, z] = [place(i, 0), place(j, 1), place(k, 2)]
      const to = [l.at[0] - x, l.at[1] - y, l.at[2] - z]
      const far = Math.hypot(...to)
      if (far > l.reach || (far > side && meet(x, y, z, to[0] / far, to[1] / far, to[2] / far, far - side * 1.8) >= 0)) continue
      const by = comes(Math.max(far, 0.45), l.reach)
      for (let v = 0; v < 3; v += 1) { near[p * 12 + v * 4] += l.colour[v] * by / 4; for (let a = 0; a < 3; a += 1) near[p * 12 + v * 4 + 1 + a] += l.colour[v] * by / 2 * to[a] / Math.max(far, 0.05) }
    }
  }
  // Which points see the next one along x, y and z: what comes to them is evened out, never through a wall.
  const beside = [1, n[0], n[0] * n[1]]
  const links = new Uint8Array(points * 3)
  for (let p = 0, k = 0; k < n[2]; k += 1) for (let j = 0; j < n[1]; j += 1) for (let i = 0; i < n[0]; i += 1, p += 1) for (let a = 0; a < 3; a += 1) {
    if (!open[p] || [i, j, k][a] === n[a] - 1 || !open[p + beside[a]]) continue
    const way = [0, 0, 0]
    way[a] = 1
    links[p * 3 + a] = meetsNothing(place(i, 0), place(j, 1), place(k, 2), way, gap[a]) ? 1 : 0
  }
  const light = new Float32Array(points * 12)
  /** `last`: with what the lamps the picture has none for throw on what is near: on the faces that was counted already. */
  function gather(last) {
    if (last) light.set(near)
    else light.fill(0)
    const [k0, k1] = [Math.PI / rays, 2 * Math.PI / rays]
    for (let p = 0; p < points; p += 1) {
      if (!open[p]) continue
      const o = p * 12
      for (let r = 0; r < rays; r += 1) {
        const f = met[p * rays + r]
        const [dx, dy, dz] = [dirs[r * 3] * k1, dirs[r * 3 + 1] * k1, dirs[r * 3 + 2] * k1]
        for (let v = 0; v < 3; v += 1) {
          const l = f < 0 ? skies[r][v] : out[f * 3 + v]
          light[o + v * 4] += l * k0
          light[o + v * 4 + 1] += l * dx
          light[o + v * 4 + 2] += l * dy
          light[o + v * 4 + 3] += l * dz
        }
      }
    }
    for (let round = 0; last && round < 3; round += 1) {
      const was = light.slice()
      for (let p = 0; p < points; p += 1) for (let a = 0; a < 3; a += 1) if (links[p * 3 + a]) {
        const q = p + beside[a]
        for (let v = 0; v < 12; v += 1) { const d = (was[q * 12 + v] - was[p * 12 + v]) * 0.14; light[p * 12 + v] += d; light[q * 12 + v] -= d }
      }
    }
    // Points inside something take what those round them have, or a wall would be dark along its middle.
    let known = open
    for (let round = 0; round < 3; round += 1) {
      const next = known.slice()
      for (let p = 0, k = 0; k < n[2]; k += 1) for (let j = 0; j < n[1]; j += 1) for (let i = 0; i < n[0]; i += 1, p += 1) {
        if (known[p]) continue
        let count = 0
        const sum = new Float32Array(12)
        for (const [q, there] of [[p - 1, i > 0], [p + 1, i < n[0] - 1], [p - n[0], j > 0], [p + n[0], j < n[1] - 1], [p - n[0] * n[1], k > 0], [p + n[0] * n[1], k < n[2] - 1]]) if (there && known[q]) { count += 1; for (let v = 0; v < 12; v += 1) sum[v] += light[q * 12 + v] }
        if (count) { next[p] = 1; for (let v = 0; v < 12; v += 1) light[p * 12 + v] = sum[v] / count }
      }
      known = next
    }
  }
  /** The light on a face from what is gathered: the point nearest to a little before it. */
  function again() {
    for (let f = 0; f < faces; f += 1) {
      const [d, i, j, k] = [at[f * 5 + 1], at[f * 5 + 2], at[f * 5 + 3], at[f * 5 + 4]]
      const m = AXIS[d]
      const spot = [i, j, k].map((v, a) => Math.min(n[a] - 1, Math.max(0, Math.floor(((v + 0.5) * side + m[a] * gap[a] * 0.6) / gap[a]))))
      const o = (spot[0] + n[0] * (spot[1] + n[1] * spot[2])) * 12
      for (let v = 0; v < 3; v += 1) {
        const comesIn = Math.max(0, light[o + v * 4] + light[o + v * 4 + 1] * m[0] + light[o + v * 4 + 2] * m[1] + light[o + v * 4 + 3] * m[2])
        out[f * 3 + v] = own[f * 3 + v] + back[f * 3 + v] / Math.PI * (first[f * 3 + v] + comesIn)
      }
    }
  }
  gather(times < 2)
  for (let t = 1; t < times; t += 1) { again(); gather(t === times - 1) }
  return { n, low, size, light, faces, points }
}

/** All of it for one picture, ready for the graphics chip: { n, low, size, colours: [red, green, blue], each four `half`s a point }. */
export function lightOf({ low, high, side, pieces, ...how }) {
  const grid = makeGrid(low, high, side)
  for (const p of pieces) fill(grid, p)
  const { light, ...got } = bounce(grid, how)
  const colours = [0, 1, 2].map(v => { const out = new Uint16Array(got.points * 4); for (let p = 0; p < got.points; p += 1) for (let a = 0; a < 4; a += 1) out[p * 4 + a] = half(light[p * 12 + v * 4 + a]); return out })
  return { ...got, colours }
}
