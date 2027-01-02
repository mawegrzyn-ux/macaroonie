// A person of the live restaurant as a mesh over bones (docs/RESTAURANT_SCENE.md 10):
// one of the shapes in people/folk.js in the colours makeCast() gives them (lookOf(),
// shared/scene/people.js). One mesh a person, so a full queue stays quick to draw.
// Metres; the front is +z, so their right hand is at -x. With every bone straight
// they stand with the arms down.

import * as THREE from 'three'

const PARENT = { pelvis: 'root', spine: 'pelvis', chest: 'spine', head: 'chest', lids: 'head', jaw: 'head', skirtL: 'pelvis', skirtR: 'pelvis' }
for (const s of 'LR') Object.assign(PARENT, { ['thigh' + s]: 'pelvis', ['shin' + s]: 'thigh' + s, ['foot' + s]: 'shin' + s, ['yoke' + s]: 'chest', ['upper' + s]: 'chest', ['fore' + s]: 'upper' + s, ['hand' + s]: 'fore' + s, ['grip' + s]: 'hand' + s, ['curl' + s]: 'grip' + s })

const [DROP, FRONT] = [0.19, new THREE.Vector3(0, 0, 1)]
const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))

/** Which of the shapes someone has: the same for the same person, staff in their uniform. */
export function shapeFor(p, people) {
  const fit = people.filter(o => o.staff === !!p.apron && (p.apron || o.woman === p.woman))
  return fit[p.figure % fit.length]
}

const FRAMES = [0x1b1b20, 0x4a2f22, 0x70737a, 0x2b3350]

/** The faces of what someone wears, as the shape holds them by kind (GROUPS in make.py). People who wear the same share them. */
function wearing(p, o) {
  const has = { base: true, under: !(p.coat && o.groups.coat), coat: p.coat, pack: p.pack, glasses: p.glasses, beard: p.beard }
  const kinds = Object.keys(o.groups).filter(g => has[g])
  const key = kinds.join()
  if (!o.worn.has(key)) {
    const parts = kinds.map(g => o.faces.subarray(o.groups[g][0] * 3, (o.groups[g][0] + o.groups[g][1]) * 3))
    const all = new Uint16Array(parts.reduce((n, a) => n + a.length, 0))
    parts.reduce((at, a) => { all.set(a, at); return at + a.length }, 0)
    o.worn.set(key, new THREE.BufferAttribute(all, 1))
  }
  return o.worn.get(key)
}

/** What each part is dyed with, in make.py's order (DYES): the picture itself, top, legs, hair, shoes, apron, cap, skin, lashes, brows, coat, backpack, glasses. */
function dyes(p, { hues }) {
  const c = (hex, by = 1) => new THREE.Color(hex).multiplyScalar(by)
  const hair = hues[Math.floor(p.figure / 7) % hues.length]
  return [c(0xffffff), c(p.top, 1.25), c(p.legs, 1.15), c(hair, 1.7), c(p.shoes, 1.6), c(p.apron || 0, 0.8), c(p.cap || 0, 0.8), c(0xffffff, 0.96 + (p.figure % 5) * 0.02), c(0x120c0a), c(hair, 0.7), c(p.coat || 0, 1.3), c(p.pack || 0, 1.1), c(FRAMES[p.figure % FRAMES.length], 1.3)]
}

/** The mesh and its bones: { mesh, bones: { name: Bone }, long: how long each part is, at: where each bone lay, rest, shoulder, letGo }. */
export function makeBody(p, { bones: names, people }, { cloth, shadow }) {
  const o = shapeFor(p, people)
  const geometry = new THREE.BufferGeometry()
  for (const [k, a] of Object.entries(o.attributes)) geometry.setAttribute(k, a)
  geometry.setIndex(wearing(p, o))
  const dye = dyes(p, o)
  const stubble = p.beard && o.groups.beard ? dye[3].clone().multiplyScalar(0.6).addScalar(0.34) : null
  const colours = new Float32Array(o.points * 3)
  for (let i = 0; i < o.points; i += 1) {
    const { r, g, b } = dye[o.mark[i * 4 + 1]]
    const by = o.mark[i * 4 + 3] / 255
    colours[i * 3] = r * by; colours[i * 3 + 1] = g * by; colours[i * 3 + 2] = b * by
    // Skin under a beard is as dark as its roots.
    if (stubble && o.rough[i]) ['r', 'g', 'b'].forEach((k, j) => { colours[i * 3 + j] *= 1 + (Math.min(1, stubble[k]) - 1) * o.rough[i] / 255 })
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))

  const { at } = o
  const long = { thigh: far(at.thighL, at.shinL), shin: far(at.shinL, at.footL), upper: far(at.upperL, at.foreL), fore: far(at.foreL, at.handL), ankle: at.footL[1], leg: Math.abs(at.thighL[0]) }
  const bones = Object.fromEntries(names.map(b => [b, Object.assign(new THREE.Bone(), { name: b })]))
  for (const [b, up] of Object.entries(PARENT)) {
    bones[up].add(bones[b])
    bones[b].position.set(...at[b].map((v, i) => v - at[up][i]))
  }
  // Shoulders at rest are lower than they were made, with the arms half up.
  for (const [s, by] of [['L', -DROP], ['R', DROP]]) {
    const yoke = bones['yoke' + s]
    const arm = bones['upper' + s].position.sub(yoke.position).applyAxisAngle(FRONT, by)
    yoke.quaternion.setFromAxisAngle(FRONT, by)
    yoke.position.x *= 1 - (o.woman ? 0.08 : 0.3)
    arm.add(yoke.position)
  }
  // A limb's bones hang one under the other, however they lay when the shape was made.
  for (const s of 'LR') {
    bones['shin' + s].position.set(0, -long.thigh, 0)
    bones['foot' + s].position.set(0, -long.shin, 0)
    bones['fore' + s].position.set(0, -long.upper, 0)
    bones['hand' + s].position.set(0, -long.fore, 0)
    // How the hand and the fingers lay goes on from the arm.
    const way = b => new THREE.Matrix3().fromArray(o.way[b]).transpose()
    const within = (b, up) => new THREE.Vector3(...at[b]).sub(new THREE.Vector3(...at[up])).applyMatrix3(way(up).transpose())
    bones['grip' + s].position.copy(within('grip' + s, 'hand' + s))
    bones['curl' + s].position.copy(within('curl' + s, 'grip' + s))
  }
  const turn = new THREE.Matrix4()
  const lay = names.map(b => {
    const w = o.way[b]
    turn.set(w[0], w[1], w[2], at[b][0], w[3], w[4], w[5], at[b][1], w[6], w[7], w[8], at[b][2], 0, 0, 0, 1)
    return turn.clone().invert()
  })
  // From the hand to the knuckles as they lay: fingers at rest are this and a little more.
  const rest = {}
  for (const s of 'LR') for (const [b, up] of [['grip', 'hand'], ['curl', 'grip']]) {
    const m = k => { const w = o.way[k + s]; return new THREE.Matrix4().set(w[0], w[1], w[2], 0, w[3], w[4], w[5], 0, w[6], w[7], w[8], 0, 0, 0, 0, 1) }
    rest[b + s] = new THREE.Quaternion().setFromRotationMatrix(m(up).transpose().multiply(m(b)))
  }
  const mesh = Object.assign(new THREE.SkinnedMesh(geometry, cloth), { customDepthMaterial: shadow })
  mesh.add(bones.root)
  mesh.bind(new THREE.Skeleton(names.map(b => bones[b]), lay), new THREE.Matrix4())
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  /** Only the colours are this one's: what the others use too stays on the graphics card. */
  function letGo() {
    for (const k of Object.keys(o.attributes)) geometry.deleteAttribute(k)
    geometry.setIndex(null)
    geometry.dispose()
    mesh.skeleton.dispose()
  }
  return { mesh, bones, long, at, rest, shoulder: [Math.abs(bones.upperL.position.x), at.chest[1] + bones.upperL.position.y], letGo }
}
