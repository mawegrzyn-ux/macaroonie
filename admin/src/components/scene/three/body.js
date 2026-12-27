// The shape of a person in the live restaurant (docs/RESTAURANT_SCENE.md 10): one
// skin over a set of bones, made in code in the look makeCast() gives them
// (lookOf(), shared/scene/people.js). One mesh a person, so a full queue stays
// quick to draw. Metres; the front is +z, so their right hand is at -x.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const BONES = ['root', 'pelvis', 'spine', 'chest', 'head', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR']
const N = Object.fromEntries(BONES.map((b, i) => [b, i]))
const PARENT = { pelvis: 'root', spine: 'pelvis', chest: 'spine', head: 'chest', thighL: 'pelvis', shinL: 'thighL', footL: 'shinL', thighR: 'pelvis', shinR: 'thighR', footR: 'shinR', upperL: 'chest', foreL: 'upperL', handL: 'foreL', upperR: 'chest', foreR: 'upperR', handR: 'foreR' }

export const HIP = 0.9
export const THIGH = 0.41
export const SHIN = 0.415
export const ANKLE = HIP - THIGH - SHIN
export const LEG_X = 0.088
export const SHOULDER = [0.172, 1.385]
export const UPPER = 0.27
export const FORE = 0.245
/** Where each bone starts, standing straight with the arms down. */
export function jointsOf(wide) {
  const at = { root: [0, 0, 0], pelvis: [0, 0.94, 0], spine: [0, 1.04, 0], chest: [0, 1.2, 0], head: [0, 1.485, 0.006] }
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    const [leg, arm] = [s * LEG_X * wide, s * SHOULDER[0] * wide]
    Object.assign(at, {
      ['thigh' + k]: [leg, HIP, 0], ['shin' + k]: [leg, HIP - THIGH, 0], ['foot' + k]: [leg, ANKLE, 0],
      ['upper' + k]: [arm, SHOULDER[1], 0], ['fore' + k]: [arm, SHOULDER[1] - UPPER, 0], ['hand' + k]: [arm, SHOULDER[1] - UPPER - FORE, 0],
    })
  }
  return at
}

const tint = (colour, by = 1) => new THREE.Color(colour).multiplyScalar(by)
const mixed = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t)

/** Skin stretched over rings [[y, width, depth, x, z]] from the top down, rounded at both ends. Widths are half. `square` 2 is an oval, more is boxier. */
function loft(rings, { round = 14, square = 2, ends = true, open = null } = {}) {
  const pos = []
  const index = []
  const [from, to] = open || [0, Math.PI * 2]
  const cols = round + 1
  for (const [y, w, d, x = 0, z = 0] of rings) {
    for (let i = 0; i <= round; i += 1) {
      const a = from + (to - from) * i / round
      const [c, s] = [Math.sin(a), Math.cos(a)]
      const f = (Math.abs(c) ** square + Math.abs(s) ** square) ** (-1 / square)
      pos.push(x + c * f * w, y, z + s * f * d)
    }
  }
  for (let r = 0; r < rings.length - 1; r += 1) for (let i = 0; i < round; i += 1) {
    const [a, b] = [r * cols + i, (r + 1) * cols + i]
    index.push(a, b, a + 1, b, b + 1, a + 1)
  }
  if (ends && !open) for (const [r, up] of [[0, true], [rings.length - 1, false]]) {
    const [y, w, d, x = 0, z = 0] = rings[r]
    pos.push(x, y + (up ? 1 : -1) * Math.min(w, d) * 0.35, z)
    const tip = pos.length / 3 - 1
    for (let i = 0; i < round; i += 1) index.push(...(up ? [tip, r * cols + i, r * cols + i + 1] : [tip, r * cols + i + 1, r * cols + i]))
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  // Where the skin closes on itself the two edges are one.
  if (!open) {
    const n = g.attributes.normal
    for (let r = 0; r < rings.length; r += 1) {
      const [a, b] = [r * cols, r * cols + round]
      const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize()
      n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z)
    }
  }
  return g
}
const ball = (r, sx = 1, sy = 1, sz = 1, n = 12) => new THREE.SphereGeometry(r, n, Math.round(n * 0.75)).scale(sx, sy, sz)
const put = (g, x = 0, y = 0, z = 0) => g.translate(x, y, z)

/** Every piece as [geometry, colour, bone] or with (y, x) => [[bone, share], ...]; the colour may be (x, y, z) => a colour. */
function pieces(p, at) {
  const out = []
  const w = p.wide
  const add = (g, colour, bone) => out.push([g, colour, bone])
  const between = (y, list) => {
    // [[height, bone], ...] from the top down: a share of each neighbour.
    for (let i = 0; i < list.length - 1; i += 1) {
      const [[a, A], [b, B]] = [list[i], list[i + 1]]
      if (y >= a) return [[A, 1]]
      if (y > b) { const t = (a - y) / (a - b); const s = t * t * (3 - 2 * t); return [[A, 1 - s], [B, s]] }
    }
    return [[list.at(-1)[1], 1]]
  }
  const trunk = y => between(y, [[1.26, 'chest'], [1.1, 'spine'], [0.98, 'pelvis']])
  const legs = (side, hem = 0) => y => between(y, [[HIP + 0.03, 'pelvis'], [HIP - 0.1, 'thigh' + side], [HIP - THIGH + 0.055 - hem, 'thigh' + side], [HIP - THIGH - 0.055, 'shin' + side]])
  const arm = side => y => between(y, [[SHOULDER[1] - UPPER + 0.05, 'upper' + side], [SHOULDER[1] - UPPER - 0.05, 'fore' + side]])

  // The trunk: hips a little wider on some, shoulders on others.
  const [hip, chest, waist] = p.soft ? [0.165, 0.158, 0.125] : [0.152, 0.176, 0.142]
  const outer = p.wears === 'coat' ? p.coat : p.top
  const body = grow => [
    [1.47, 0.055 + grow, 0.052 + grow, 0, -0.008], [1.455, 0.082 * w + grow, 0.062 + grow, 0, -0.01], [1.432, 0.125 * w + grow, 0.072 + grow, 0, -0.01], [1.402, 0.16 * w + grow, 0.086 + grow, 0, -0.006], [1.35, chest * w + grow, 0.102 + grow, 0, 0],
    [1.27, (chest - 0.004) * w + grow, 0.113 + grow, 0, p.soft ? 0.012 : 0.004], [1.17, (waist + 0.012) * w + grow, 0.1 + grow, 0, 0.002], [1.08, waist * w + grow, 0.095 * (0.6 + 0.4 * w) + grow, 0, 0.002],
    [1.0, (hip - 0.012) * w + grow, 0.104 + grow, 0, 0], [grow ? 0.93 : 0.965, hip * w + grow - (grow ? 0 : 0.006), 0.112 + grow - (grow ? 0 : 0.008), 0, -0.004], ...(grow ? [[0.885, (hip - 0.004) * w + grow, 0.11 + grow, 0, -0.004]] : []),
  ]
  add(loft(body(0), { round: 20, square: 2.3 }), tint(p.top), trunk)
  // Trousers from the waist down.
  const low = p.wears === 'dress' ? p.top : p.legs
  add(loft([[0.99, (hip - 0.008) * w + 0.004, 0.108], [0.93, hip * w + 0.004, 0.115, 0, -0.004], [0.87, (hip - 0.022) * w, 0.108, 0, -0.003], [0.825, (hip - 0.075) * w, 0.085], [0.79, (hip - 0.11) * w, 0.05]], { round: 18, square: 2.4 }), tint(low), 'pelvis')
  if (p.wears === 'coat') {
    add(loft(body(0.014).map((r, i) => (i > 9 ? [r[0] - 0.05, r[1] + 0.012, r[2] + 0.012, r[3], r[4]] : r)), { round: 20, square: 2.3, open: [0.34, Math.PI * 2 - 0.34] }), tint(p.coat), trunk)
    for (const s of [1, -1]) add(put(new THREE.BoxGeometry(0.03, 0.17, 0.012).rotateZ(s * 0.24), s * 0.052, 1.36, 0.104), tint(p.coat, 0.8), 'chest')
  }
  if (p.wears === 'hoodie') {
    add(put(new THREE.TorusGeometry(0.075, 0.032, 8, 18).rotateX(1.25).scale(1.12, 1, 1.05), 0, 1.45, -0.018), tint(p.top, 0.86), 'chest')
    add(put(ball(0.075, 1.15, 0.9, 0.55), 0, 1.42, -0.09), tint(p.top, 0.86), 'chest')
    add(loft([[1.09, 0.085 * w, 0.02, 0, 0.085], [1.0, 0.1 * w, 0.022, 0, 0.09]], { square: 4 }), tint(p.top, 0.88), 'spine')
  }
  if (p.wears === 'shirt') {
    for (const s of [1, -1]) add(put(new THREE.BoxGeometry(0.05, 0.024, 0.045).rotateZ(s * 0.5), s * 0.034, 1.462, 0.03), tint(p.top, 1.12), 'chest')
    add(put(new THREE.BoxGeometry(0.014, 0.42, 0.006), 0, 1.2, 0.114), tint(p.top, 0.86), trunk)
  }
  // Cloth that hangs over both legs: lower down it goes with the knees.
  const hem = (y, x) => {
    const t = Math.max(0, Math.min(1, (0.94 - y) / 0.34)) * 0.85
    const left = Math.max(0, Math.min(1, 0.5 + x / 0.16))
    return y > 0.98 ? trunk(y) : [['pelvis', 1 - t], ['thighL', t * left], ['thighR', t * (1 - left)]]
  }
  if (p.wears === 'dress') {
    add(loft([[1.06, (waist + 0.004) * w + 0.002, 0.098], [0.98, (hip + 0.002) * w + 0.004, 0.116], [0.9, (hip + 0.018) * w, 0.134], [0.72, (hip + 0.04) * w, 0.158], [0.55, (hip + 0.055) * w, 0.178]], { round: 24, ends: false }), tint(p.top), hem)
  }
  if (p.apron) {
    // A front and the string round the back.
    const front = [[1.33, 0.105 * w, 0.123], [1.27, 0.125 * w, 0.132], [1.18, 0.15 * w, 0.124], [1.1, 0.158 * w, 0.118], [0.98, 0.178 * w, 0.134], [0.84, 0.19 * w, 0.15], [0.72, 0.195 * w, 0.156], [0.6, 0.197 * w, 0.158]]
    add(loft(front, { round: 14, open: [-1.1, 1.1] }), tint(p.apron, 0.72), hem)
    add(loft([[1.085, (waist + 0.01) * w, 0.108], [1.06, (waist + 0.012) * w, 0.11]], { round: 18, ends: false }), tint(p.apron, 0.5), 'spine')
    for (const s of [1, -1]) add(put(new THREE.BoxGeometry(0.016, 0.16, 0.008).rotateZ(-s * 0.16).rotateX(-0.3), s * 0.07, 1.39, 0.096), tint(p.apron, 0.5), 'chest')
  }
  if (p.pack) {
    add(loft([[1.41, 0.09, 0.04, 0, -0.16], [1.36, 0.125, 0.068, 0, -0.165], [1.16, 0.132, 0.078, 0, -0.17], [1.06, 0.12, 0.066, 0, -0.165]], { square: 3.5 }), tint(p.coat), 'chest')
    for (const s of [1, -1]) add(put(new THREE.TorusGeometry(0.11, 0.011, 6, 14, Math.PI * 1.05).rotateY(Math.PI / 2).scale(1.6, 1.05, 1), s * 0.1 * w, 1.335, -0.004), tint(p.coat, 0.75), 'chest')
  }

  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    // A leg: thigh, knee, calf, and a shoe with its sole.
    const lx = at['thigh' + k][0]
    const girth = 0.75 + 0.25 * w
    const bare = p.shorts || p.wears === 'dress'
    const knee = HIP - THIGH
    const cloth = [[HIP + 0.06, 0.05 * girth, 0.085, lx], [HIP + 0.02, 0.068 * girth, 0.104, lx, -0.003], [HIP - 0.04, 0.079 * girth, 0.105, lx, -0.003], [HIP - 0.11, 0.081 * girth, 0.092, lx], [HIP - 0.24, 0.07 * girth, 0.076, lx], [knee + 0.03, 0.058 * girth, 0.063, lx, 0.004], [knee - 0.03, 0.055 * girth, 0.06, lx, 0.002]]
    const calf = [[knee - 0.12, 0.054 * girth, 0.061, lx, -0.007], [knee - 0.26, 0.047 * girth, 0.052, lx, -0.004], [ANKLE - 0.005, 0.046 * girth, 0.054, lx, 0.002]]
    if (bare) {
      const thin = r => [r[0], r[1] * 0.84, r[2] * 0.84, r[3], r[4] || 0]
      add(loft([...cloth, ...calf].map(thin)), tint(p.skin), legs(k))
      if (p.shorts) add(loft([...cloth.slice(0, 5), [knee + 0.06, 0.072 * girth, 0.078, lx]], { ends: false }), tint(p.legs), legs(k, 0.12))
    } else add(loft([...cloth, ...calf]), tint(p.legs), legs(k))
    const foot = 'foot' + k
    const shoe = new THREE.CapsuleGeometry(0.043, 0.15, 5, 12).rotateX(Math.PI / 2).scale(1.02, 1.05, 1)
    const flat = shoe.attributes.position
    for (let i = 0; i < flat.count; i += 1) if (flat.getY(i) < -0.026) flat.setY(i, -0.026)
    for (let i = 0; i < flat.count; i += 1) if (flat.getY(i) > 0 && flat.getZ(i) > 0) flat.setY(i, flat.getY(i) * (1 - flat.getZ(i) * 3.2))
    shoe.computeVertexNormals()
    add(put(shoe, lx, 0.042, 0.042), tint(p.shoes), foot)
    add(put(new THREE.CapsuleGeometry(0.046, 0.15, 3, 12).rotateX(Math.PI / 2).scale(1.02, 0.2, 1.01), lx, 0.01, 0.042), tint(p.shoes === 0xe8e6e2 ? 0xc9c6c0 : 0xd8d4cc, p.apron ? 0.12 : 1), foot)
    add(loft([[ANKLE + 0.045, 0.048, 0.055, lx, 0.001], [0.045, 0.046, 0.056, lx, 0.004]]), bare ? new THREE.Color(0xe9e6df) : tint(p.legs), foot)

    // An arm: sleeve, elbow, wrist, and a hand with a thumb.
    const ax = at['upper' + k][0]
    const thick = 0.8 + 0.2 * w
    const [sh, el, wr] = [SHOULDER[1], SHOULDER[1] - UPPER, SHOULDER[1] - UPPER - FORE]
    const long = p.wears === 'coat' || p.wears === 'hoodie' || p.wears === 'shirt'
    const upperArm = [[sh + 0.042, 0.022 * thick, 0.026, ax - s * 0.03], [sh + 0.032, 0.041 * thick, 0.045, ax - s * 0.021], [sh + 0.01, 0.054 * thick, 0.058, ax - s * 0.009], [sh - 0.025, 0.057 * thick, 0.062, ax - s * 0.002], [sh - 0.08, 0.053 * thick, 0.058, ax], [sh - 0.17, 0.046 * thick, 0.05, ax], [el, 0.041 * thick, 0.044, ax]]
    const lowerArm = [[el - 0.06, 0.041 * thick, 0.044, ax], [el - 0.15, 0.035 * thick, 0.037, ax], [wr + 0.012, 0.027, 0.031, ax]]
    const wide = r => [r[0], r[1] + (p.wears === 'shirt' ? 0.004 : 0.009), r[2] + (p.wears === 'shirt' ? 0.004 : 0.009), r[3]]
    if (long) {
      add(loft([...upperArm, ...lowerArm].map(wide)), tint(outer), arm(k))
      add(loft([[wr + 0.03, 0.036, 0.04, ax], [wr + 0.004, 0.034, 0.038, ax]]), tint(outer, 0.8), 'fore' + k)
    } else {
      add(loft([...upperArm, ...lowerArm].map(r => [r[0], r[1] * 0.9, r[2] * 0.9, r[3]])), tint(p.skin), arm(k))
      add(loft([...upperArm.slice(0, 5), [sh - 0.165, 0.054 * thick, 0.059, ax]].map(r => [r[0], r[1] + 0.003, r[2] + 0.003, r[3]])), tint(p.top), 'upper' + k)
    }
    const hand = 'hand' + k
    add(loft([[wr + 0.015, 0.021, 0.026, ax], [wr - 0.03, 0.02, 0.037, ax], [wr - 0.065, 0.0185, 0.039, ax], [wr - 0.1, 0.016, 0.034, ax, 0.002], [wr - 0.135, 0.0125, 0.026, ax, 0.004]], { round: 10, square: 2.6 }), tint(p.skin), hand)
    add(put(new THREE.CapsuleGeometry(0.0105, 0.038, 3, 8).rotateX(-0.6), ax - s * 0.004, wr - 0.045, 0.04), tint(p.skin), hand)
  }

  head(p, add)
  return out
}

function head(p, add) {
  const y = 1.612
  add(loft([[1.53, 0.044, 0.047, 0, 0.004], [1.49, 0.046, 0.048, 0, -0.002], [1.44, 0.058, 0.054, 0, -0.008]]), tint(p.skin, 0.93), y0 => (y0 > 1.48 ? [['head', 0.6], ['chest', 0.4]] : [['chest', 1]]))
  // Skull, cheeks, jaw and chin.
  const jaw = p.soft ? 0.92 : 1
  add(loft([
    [y + 0.122, 0.03, 0.036, 0, -0.012], [y + 0.107, 0.056, 0.066, 0, -0.011], [y + 0.075, 0.077, 0.091, 0, -0.008], [y + 0.035, 0.0845, 0.1, 0, -0.004], [y - 0.005, 0.083, 0.1, 0, -0.001],
    [y - 0.04, 0.077 * jaw, 0.09, 0, 0.005], [y - 0.07, 0.066 * jaw, 0.077, 0, 0.012], [y - 0.095, 0.049 * jaw, 0.057, 0, 0.022], [y - 0.111, 0.029 * jaw, 0.036, 0, 0.032],
  ], { round: 22, square: 2.15 }), tint(p.skin), 'head')
  const dark = tint(p.skin, 0.8)
  // Nose, ears, lips.
  add(put(new THREE.ConeGeometry(0.0145, 0.042, 8).rotateX(-0.42), 0, y - 0.006, 0.101), tint(p.skin, 0.97), 'head')
  add(put(ball(0.0125, 1.15, 0.8, 0.9, 8), 0, y - 0.024, 0.104), tint(p.skin, 0.95), 'head')
  add(put(ball(0.022, 1, 0.3, 0.42, 10), 0, y - 0.058, 0.088), mixed(p.skin, 0xa03c3c, p.soft ? 0.5 : 0.28), 'head')
  for (const s of [1, -1]) {
    add(put(ball(0.024, 0.42, 1, 0.75, 8), s * 0.086, y - 0.006, -0.004), dark, 'head')
    add(put(ball(0.0135, 1.15, 0.6, 0.6, 10), s * 0.0325, y + 0.011, 0.0885), new THREE.Color(0xe9e4dc), 'head')
    add(put(ball(0.0076, 1, 1, 0.6, 8), s * 0.032, y + 0.0105, 0.0945), new THREE.Color(0x2a1d17), 'head')
    // The lid, over the top of the eye.
    add(put(ball(0.0152, 1.15, 0.5, 0.72, 10), s * 0.0325, y + 0.0205, 0.0872), tint(p.skin, 0.9), 'head')
    add(put(new THREE.CapsuleGeometry(0.0042, 0.024, 2, 6).rotateZ(Math.PI / 2 + s * 0.06), s * 0.034, y + 0.036, 0.0945), tint(p.hair, 0.75), 'head')
    if (p.glasses) add(put(new THREE.TorusGeometry(0.0195, 0.0024, 6, 16), s * 0.033, y + 0.013, 0.103), new THREE.Color(0x1b1b20), 'head')
  }
  if (p.glasses) {
    add(put(new THREE.BoxGeometry(0.02, 0.004, 0.004), 0, y + 0.017, 0.104), new THREE.Color(0x1b1b20), 'head')
    for (const s of [1, -1]) add(put(new THREE.BoxGeometry(0.003, 0.005, 0.104).rotateY(-s * 0.33), s * 0.07, y + 0.016, 0.052), new THREE.Color(0x1b1b20), 'head')
  }
  if (p.beard) add(loft([[y - 0.032, 0.0795, 0.09, 0, 0.0065], [y - 0.07, 0.069, 0.081, 0, 0.013], [y - 0.098, 0.052, 0.062, 0, 0.023], [y - 0.117, 0.03, 0.038, 0, 0.033]], { round: 14, open: [-1.9, 1.9] }), tint(p.hair, 0.9), 'head')

  // Hair: over the skull down to its own line, in strands, then what each cut adds.
  const { cut } = p
  const strands = (x, y0, z) => {
    const a = Math.atan2(x, z) + (cut === 'parted' ? (y0 - y) * 3 : 0)
    const n = Math.sin(a * 23) * 0.5 + Math.sin(a * 41 + 1.3) * 0.3 + Math.sin(y0 * 90 + a * 7) * 0.2
    return tint(p.hair, 1 + n * 0.17)
  }
  const shell = (low, thick, front = 0.5) => {
    const g = new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, 2.1)
    const v = g.attributes.position
    for (let i = 0; i < v.count; i += 1) {
      const [a, b, c] = [v.getX(i), v.getY(i), v.getZ(i)]
      const m = Math.hypot(a, c) || 1
      const [sx, sz] = [a / m, c / m]
      // Down to `low` behind, before the ear at the sides, and up to the hairline at the front.
      const line = sz > 0.1 ? low + (front - low) * Math.min(1, (sz - 0.1) / 0.5) + (cut === 'parted' ? sx * 0.1 : 0) - (sz < 0.45 ? 0.05 : 0) : low
      const k = Math.max(b, line)
      const r = Math.sqrt(Math.max(0, 1 - k * k))
      const wave = 1 + (thick > 0.006 ? 0.014 * Math.sin(Math.atan2(sx, sz) * 23) : 0)
      // More of it on top, swept up at the front or over to one side.
      const over = Math.min(1, Math.max(0, (k - 0.3) / 0.45))
      const up = p.cap ? 0 : over * (cut === 'short' ? 0.004 + Math.max(0, sz) * r * 0.017 : cut === 'parted' ? 0.007 + sx * r * 0.012 : 0.003)
      const end = b < line ? 0.35 : 1 // thin where it ends, not a rim
      const crown = k > 0 ? k ** 0.82 : k // rounder than an egg
      v.setXYZ(i, sx * r ** 0.88 * (0.0855 + thick * end) * wave, crown * (0.117 + thick * end) + up, sz * r ** 0.88 * (0.1015 + thick * end) * wave + (cut === 'short' ? up * 0.35 : 0))
    }
    g.computeVertexNormals()
    return put(g, 0, y + 0.004, -0.005)
  }
  if (cut === 'shaved') add(shell(-0.12, 0.004, 0.55), mixed(p.hair, p.skin, 0.4), 'head')
  else add(shell({ short: -0.2, parted: -0.22, curly: -0.25, bob: -0.5, long: -0.5, tail: -0.36, bun: -0.36 }[cut], p.cap ? 0.007 : { curly: 0.018, short: 0.011, parted: 0.012 }[cut] || 0.013), strands, 'head')
  if (cut === 'curly' && !p.cap) for (let i = 0; i < 22; i += 1) {
    const [a, b] = [i * 2.4, 0.25 + (i / 22) * 1.15]
    add(put(ball(0.03 - (i % 3) * 0.003, 1, 1, 1, 7), Math.sin(a) * Math.sin(b) * 0.09, y + 0.015 + Math.cos(b) * 0.122, Math.cos(a) * Math.sin(b) * 0.098 - 0.008), tint(p.hair, 0.92 + (i % 3) * 0.08), 'head')
  }
  if (cut === 'bob' || cut === 'long') {
    const end = cut === 'long' ? 1.33 : 1.505
    add(loft([[y + 0.055, 0.094, 0.104, 0, -0.012], [y - 0.02, 0.099, 0.1, 0, -0.02], [(y + end) / 2 - 0.02, 0.1, 0.075, 0, -0.036], [end, 0.088, 0.05, 0, -0.052]], { round: 18, open: [1.0, Math.PI * 2 - 1.0] }), strands, y0 => (y0 < 1.46 ? [['head', 0.45], ['chest', 0.55]] : [['head', 1]]))
    add(loft([[y - 0.02, 0.08, 0.04, 0, -0.07], [end + 0.02, 0.076, 0.026, 0, -0.082], [end - 0.02, 0.05, 0.016, 0, -0.08]]), tint(p.hair, 0.92), y0 => (y0 < 1.46 ? [['head', 0.45], ['chest', 0.55]] : [['head', 1]]))
  }
  if (cut === 'tail') add(loft([[y + 0.045, 0.02, 0.02, 0, -0.112], [y + 0.02, 0.03, 0.03, 0, -0.135], [y - 0.07, 0.03, 0.028, 0, -0.142], [y - 0.17, 0.012, 0.012, 0, -0.128]], { round: 10 }), strands, y0 => (y0 < 1.5 ? [['head', 0.7], ['chest', 0.3]] : [['head', 1]]))
  if (cut === 'bun') add(put(ball(0.043, 1, 0.95, 0.9), 0, y + (p.cap ? 0.0 : 0.085), -0.108), tint(p.hair, 0.95), 'head')
  if (p.cap) {
    const g = new THREE.SphereGeometry(1, 22, 10, 0, Math.PI * 2, 0, 1.5).scale(0.102, 0.108, 0.117)
    add(put(g, 0, y + 0.036, -0.006), tint(p.cap, 0.72), 'head')
    const peak = new THREE.CylinderGeometry(0.083, 0.083, 0.011, 18, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 1.05).rotateX(0.16)
    add(put(peak, 0, y + 0.043, 0.088), tint(p.cap, 0.5), 'head')
    add(put(ball(0.009, 1, 0.6, 1, 6), 0, y + 0.145, -0.006), tint(p.cap, 0.5), 'head')
  }
}

/** The mesh and its bones: { mesh, bones: { name: Bone }, joints }. */
export function makeBody(p, material) {
  const joints = jointsOf(p.wide)
  const done = pieces(p, joints).map(([g, colour, bone]) => {
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()])
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k)
    const v = g.attributes.position
    const n = v.count
    const [colours, which, share] = [new Float32Array(n * 3), new Uint16Array(n * 4), new Float32Array(n * 4)]
    for (let i = 0; i < n; i += 1) {
      ;(colour.isColor ? colour : colour(v.getX(i), v.getY(i), v.getZ(i))).toArray(colours, i * 3)
      const by = typeof bone === 'string' ? [[bone, 1]] : bone(v.getY(i), v.getX(i))
      by.forEach(([b, s], k) => { which[i * 4 + k] = N[b]; share[i * 4 + k] = s })
    }
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    g.setAttribute('skinIndex', new THREE.BufferAttribute(which, 4))
    g.setAttribute('skinWeight', new THREE.BufferAttribute(share, 4))
    return g
  })
  const geometry = mergeGeometries(done)
  for (const g of done) g.dispose()
  const bones = Object.fromEntries(BONES.map(b => [b, Object.assign(new THREE.Bone(), { name: b })]))
  for (const [b, up] of Object.entries(PARENT)) {
    bones[up].add(bones[b])
    bones[b].position.set(...joints[b].map((v, i) => v - joints[up][i]))
  }
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.add(bones.root)
  mesh.updateMatrixWorld(true)
  mesh.bind(new THREE.Skeleton(BONES.map(b => bones[b])))
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  return { mesh, bones, joints }
}
