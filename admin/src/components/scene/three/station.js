// What cooks work with, drawn (docs/RESTAURANT_SCENE.md 32). Each thing they work at
// has its board, its food and its tools, which lie there whether anyone does or not;
// shared/scene/chores.js says where each is at a moment, and the hand that holds one
// follows it (person.js). The baskets, woks and pans that are part of a thing are
// drawn with it (`t.tool()` in kinds.js) and moved here.

import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { addTools, CARRIED, EDGE, handled, HOLDS, momentOf, trayAt } from '@shared/scene/chores.js'

const [STEEL, SHINE, BLACK, WOOD, CARD, LID, BOARD] = [0x8f959b, 0xa9afb5, 0x1c1c20, 0xb98a5a, 0xd9b27a, 0xc79c60, 0xe9e5d8]
const [CRUST, GOLD, MEAT, GREEN, FRIES] = [0x9c4f1e, 0xb8742c, 0x6b3a22, 0x6b9a45, 0xe3ac4a]

/** Shapes as one mesh, each of its colour: [shape, colour, x, y, z, turn about x, about y, about z]. */
function shapes(parts, material) {
  const all = mergeGeometries(parts.map(([g, colour, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0]) => {
    const own = g.index ? g.toNonIndexed() : g
    if (own !== g) g.dispose()
    own.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)))
    own.deleteAttribute('uv')
    const c = new THREE.Color(colour)
    own.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: own.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3))
    return own
  }))
  const m = new THREE.Mesh(all, material)
  m.castShadow = m.receiveShadow = true
  return m
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d)
const rod = (r, long) => new THREE.CylinderGeometry(r, r, long, 7).rotateX(Math.PI / 2)
const disc = (r1, r2, h, n = 18) => new THREE.CylinderGeometry(r1, r2, h, n)
const lump = (r, a = 1, b = 0.7, c = 1.2) => new THREE.IcosahedronGeometry(r, 1).scale(a, b, c)
/** A piece of fried chicken: thick at one end, no two alike, its crust rough. */
function piece(r, n) {
  const g = new THREE.IcosahedronGeometry(r, 2)
  g.deleteAttribute('uv')
  g.deleteAttribute('normal')
  const own = mergeVertices(g)
  const at = own.attributes.position
  for (let i = 0; i < at.count; i += 1) {
    const [x, y, z] = [at.getX(i) / r, at.getY(i) / r, at.getZ(i) / r]
    const by = 1 + 0.13 * Math.sin(x * 5 + n * 1.7) * Math.sin(y * 6 + n) + 0.1 * Math.sin(z * 9 + n * 2.3) * Math.cos(x * 8)
    const thick = 0.78 + 0.34 * Math.sin(z * 1.5 + 0.6)
    at.setXYZ(i, x * r * by * thick, y * r * by * thick * 0.72, z * r * 1.75 * by + 0.0)
  }
  own.computeVertexNormals()
  return own
}

// A tool's working end is where it is said to be and its handle runs back towards the cook. `grip` is where a hand
// holds it, `palm` how far that hand is turned down (1) from looking inwards (0).
const TOOLS = {
  knife: { grip: [0, 0.004, -0.265], parts: () => [[box(0.003, 0.036, 0.2), SHINE, 0, 0.004, -0.1], [box(0.003, 0.02, 0.03), SHINE, 0, -0.002, 0.008, 0.35], [box(0.02, 0.026, 0.12), BLACK, 0, 0.008, -0.26]] },
  blade: { grip: [0, 0, -0.4], parts: () => [[box(0.003, 0.03, 0.34), SHINE, 0, 0, -0.17], [box(0.02, 0.028, 0.12), BLACK, 0, 0, -0.4]] },
  tongs: { grip: [0, 0.01, -0.2], parts: () => [-1, 1].flatMap(s => [[box(0.012, 0.003, 0.25), SHINE, s * 0.012, 0.004, -0.125, 0, s * -0.05], [box(0.024, 0.004, 0.03), SHINE, s * 0.016, 0.002, -0.006, 0, 0, s * 0.7]]) },
  slice: { grip: [0, 0.03, -0.31], parts: () => [[box(0.085, 0.003, 0.11), SHINE, 0, 0, 0], [rod(0.005, 0.16), STEEL, 0, 0.014, -0.13, 0.16], [rod(0.012, 0.13), BLACK, 0, 0.03, -0.27, 0.06]] },
  ladle: { grip: [0, 0, -0.34], parts: () => [[new THREE.SphereGeometry(0.045, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), SHINE, 0, 0.02, 0, -0.55], [rod(0.006, 0.26), STEEL, 0, 0, -0.17], [rod(0.012, 0.11), WOOD, 0, 0, -0.34]] },
  spoon: { grip: [0, 0, -0.27], parts: () => [[lump(0.03, 1, 0.25, 1.35), WOOD, 0, 0, 0], [rod(0.008, 0.3), WOOD, 0, 0, -0.17]] },
  scoop: { grip: [0.02, 0.055, -0.19], parts: () => [[box(0.15, 0.003, 0.17), STEEL, 0, 0, -0.02], ...[-1, 1].map(s => [box(0.003, 0.055, 0.17), STEEL, s * 0.075, 0.027, -0.02]), [box(0.15, 0.055, 0.003), STEEL, 0, 0.027, -0.105], [rod(0.013, 0.11), BLACK, 0.02, 0.055, -0.17],
    ...Array.from({ length: 22 }, (_, k) => [box(0.01, 0.01, 0.065), k % 4 ? FRIES : 0xd1892c, ((k * 37) % 23 / 23 - 0.5) * 0.12, 0.01 + (k % 5) * 0.008, ((k * 53) % 19 / 19 - 0.5) * 0.12 - 0.02, (k % 3 - 1) * 0.3, k * 1.7])] },
  plate: { grip: [0.105, 0.004, -0.01], palm: 0.15, parts: () => [[disc(0.125, 0.075, 0.014, 26), 0xf2f1ec], [disc(0.074, 0.074, 0.003, 24), 0xe3e1da, 0, 0.0075]] },
  sponge: { grip: [0, 0.01, 0], parts: () => [[box(0.1, 0.022, 0.065), 0xe8c33a], [box(0.1, 0.008, 0.065), 0x3f7d4a, 0, -0.015]] },
  cloth: { grip: [0, 0.01, 0], parts: () => [[box(0.17, 0.01, 0.12), 0x6fa3c7], [box(0.1, 0.01, 0.1), 0x86b6d6, 0.02, 0.009, 0.01, 0, 0.3]] },
  bite: { parts: () => [[piece(0.021, 3), CRUST]] },
  patty0: { parts: () => [[disc(0.047, 0.05, 0.017), MEAT]] },
  patty1: { parts: () => [[disc(0.047, 0.05, 0.017), MEAT]] },
}

/** What stays where it is on the worktop: the board and what is on it, the box that is filled. */
const LAID = {
  chop: ({ top, board: x }) => [
    [box(0.44, 0.018, 0.29), BOARD, x, top + 0.009, EDGE + 0.2],
    ...[0.1, 0.17].map((dx, i) => [piece(0.026, i + 1), [GOLD, CRUST][i], x + dx, top + 0.034, EDGE + 0.18 + i * 0.03, 0, 1.2 + i * 0.5]),
    ...Array.from({ length: 16 }, (_, k) => [box(0.012, 0.01, 0.035), [GOLD, CRUST, GREEN][k % 3], x - 0.16 + ((k * 29) % 17) / 17 * 0.13, top + 0.023 + (k % 3) * 0.006, EDGE + 0.11 + ((k * 41) % 13) / 13 * 0.15, 0, k * 1.3]),
  ],
  pack: ({ top, board: x }) => [
    [box(0.22, 0.02, 0.26), STEEL, x - 0.19, top + 0.01, EDGE + 0.2],
    ...Array.from({ length: 13 }, (_, k) => [piece(0.021, k), [CRUST, GOLD, 0x8a431a][k % 3], x - 0.19 + ((k * 31) % 11 / 11 - 0.5) * 0.15, top + 0.034 + (k % 4 ? 0 : 0.02), EDGE + 0.2 + ((k * 17) % 13 / 13 - 0.5) * 0.18, 0, k * 2.1]),
    // An open box: its floor, its sides and the lid up behind it.
    [box(0.18, 0.005, 0.14), LID, x + 0.09, top + 0.003, EDGE + 0.2],
    ...[-1, 1].flatMap(s => [[box(0.004, 0.055, 0.14), CARD, x + 0.09 + s * 0.09, top + 0.028, EDGE + 0.2], [box(0.18, 0.055, 0.004), CARD, x + 0.09, top + 0.028, EDGE + 0.2 + s * 0.07]]),
    [box(0.18, 0.13, 0.004), CARD, x + 0.09, top + 0.115, EDGE + 0.3, 0.25],
    ...Array.from({ length: 5 }, (_, k) => [piece(0.021, k), [CRUST, GOLD][k % 2], x + 0.05 + (k % 3) * 0.04, top + 0.02, EDGE + 0.17 + (k % 2) * 0.06, 0, k * 1.9]),
  ],
}

const e = new THREE.Euler(0, 0, 0, 'YXZ')
const q = new THREE.Quaternion()
const ONE = new THREE.Vector3(1, 1, 1)
/** A place as chores.js tells it, [x, y, z, pitch, turn, roll], as a matrix. */
const matrixOf = ([x, y, z, pitch = 0, turn = 0, roll = 0], m = new THREE.Matrix4()) => m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(pitch, turn, roll)), ONE)
const point = p => new THREE.Vector3(...p)

/** One cook's place at a thing: { group, set(task, secs) gives the moment with where its tools' grips are, dispose() }. */
export function makeStation(s, material) {
  const group = new THREE.Group()
  group.position.set(s.at[0], 0, s.at[1])
  group.rotation.y = Math.atan2(s.look[0], s.look[1])
  const laid = LAID[s.work]?.(s)
  if (laid) group.add(shapes(laid, material))
  const brought = new Map()
  let own = []
  let from
  let home = {}

  /** The tools that are part of the thing, [{ id, name, holder, grip, middle, r, moves }] in its own frame: others when the room was built again. True when something is new to draw. */
  function take(tools) {
    if (from === tools) return false
    from = tools
    group.updateWorldMatrix(true, false)
    own = (tools || []).map(t => {
      t.holder.parent.updateWorldMatrix(true, false)
      const out = new THREE.Matrix4().copy(t.holder.parent.matrixWorld).invert().multiply(group.matrixWorld)
      const back = out.clone().invert()
      const here = p => point(p).applyMatrix4(back).toArray()
      t.holder.matrixAutoUpdate = false
      return { ...t, out, back, grip: here(t.grip), middle: t.middle && here(t.middle) }
    })
    home = addTools(s, own)
    for (const [name, m] of brought) if (!home[name]) { group.remove(m); m.geometry.dispose(); brought.delete(name) }
    for (const name of Object.keys(home)) {
      if (!brought.has(name)) { const m = shapes(TOOLS[name].parts(), material); m.matrixAutoUpdate = false; group.add(m); brought.set(name, m) }
    }
    return true
  }

  return {
    group, take,
    /** As it is `u` seconds into a visit, or as it is left when nobody is there. Hands that hold something are told where: { at, palm } in the picture. */
    set(task, u = 0) {
      const now = task ? momentOf(s, u, task.n, own) : null
      const grips = {}
      for (const [name, m] of brought) {
        matrixOf(now?.tools[name] || home[name], m.matrix)
        const { grip, palm = 1 } = TOOLS[name]
        if (grip) grips[name] = { at: point(grip).applyMatrix4(m.matrix), palm }
      }
      for (const t of own) {
        const moved = now?.tools[t.id]
        const way = matrixOf(moved ? [0, 0, 0, ...moved.slice(3)] : [0, 0, 0])
        // Turned about the hand that holds it.
        const [x, y, z] = t.grip
        const m = new THREE.Matrix4().makeTranslation(x + (moved?.[0] || 0), y + (moved?.[1] || 0), z + (moved?.[2] || 0)).multiply(way).multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z))
        grips[t.id] = { at: point(t.grip).applyMatrix4(m), palm: 1 }
        t.holder.matrix.multiplyMatrices(t.out, m).multiply(t.back)
      }
      if (!now) return null
      group.updateWorldMatrix(true, false)
      const hand = h => (h?.tool && grips[h.tool] ? { holds: h.tool, palm: grips[h.tool].palm, at: grips[h.tool].at.applyMatrix4(group.matrixWorld) } : h?.at ? { free: h.at } : null)
      return { ...now, L: hand(now.L), R: hand(now.R) }
    },
    dispose() { group.traverse(m => m.geometry?.dispose()) },
  }
}

/** What a cook carries from one worktop to another: a steel pan of food, in the picture's own place. */
export function makeTray(material) {
  const food = Array.from({ length: 15 }, (_, k) => [piece(0.024, k), [CRUST, GOLD, 0x8a431a][k % 3], ((k * 31) % 11 / 11 - 0.5) * 0.24, 0.028 + (k % 4 ? 0 : 0.018), ((k * 17) % 13 / 13 - 0.5) * 0.15, 0, k * 2.1])
  const mesh = shapes([
    [box(0.3, 0.004, 0.2), STEEL, 0, 0.002, 0], ...[-1, 1].flatMap(s => [[box(0.004, 0.04, 0.2), SHINE, s * 0.15, 0.02, 0], [box(0.3, 0.04, 0.004), SHINE, 0, 0.02, s * 0.1]]),
    ...[-1, 1].map(s => [box(0.022, 0.004, 0.22), SHINE, s * 0.16, 0.041, 0]), ...food], material)
  mesh.matrixAutoUpdate = false
  const [a, b] = [new THREE.Matrix4(), new THREE.Matrix4()]
  const [p1, p2, q1, q2, one] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Vector3()]
  return {
    mesh,
    /** Before its cook (`body`, where they stand as a matrix), on a station (`on`, a matrix, and `s`), or between the two: `task` with `u` seconds of it. Gives where hands hold it, or null. */
    set(body, tall, on, s, task, u) {
      const k = task ? handled(u, task.work === 'down') : { k: on ? 0 : 1, holds: !on }
      const [x, y, z] = CARRIED
      a.multiplyMatrices(body, matrixOf([x, y * tall, z, 0, 0, 0], b))
      if (on) {
        a.decompose(p1, q1, one)
        new THREE.Matrix4().multiplyMatrices(on, matrixOf(trayAt(s), b)).decompose(p2, q2, one)
        p2.lerp(p1, k.k)
        p2.y += 0.05 * Math.sin(Math.PI * k.k)
        a.compose(p2, q2.slerp(q1, k.k), ONE)
      }
      mesh.matrix.copy(a)
      if (!k.holds) return null
      const hand = side => ({ holds: 'tray', palm: 0, at: new THREE.Vector3(side * HOLDS, 0.025, 0).applyMatrix4(a) })
      return { L: hand(1), R: hand(-1) }
    },
    dispose() { mesh.geometry.dispose() },
  }
}
