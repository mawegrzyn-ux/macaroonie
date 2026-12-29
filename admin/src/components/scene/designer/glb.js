// A 3D model file read in the browser and made small enough to draw in a room
// full of things (docs/RESTAURANT_SCENE.md 23): fewer triangles in the same shape, its
// pictures no larger than they are seen, what has no picture joined by colour. What comes
// out is what shared/scene/model.js packs. Loaded only by the window that takes one.

import * as THREE from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import dracoWrapper from 'three/addons/libs/draco/gltf/draco_wasm_wrapper.js?url'
import dracoWasm from 'three/addons/libs/draco/gltf/draco_decoder.wasm?url'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import { MAX_FACES, PICTURES, packModel } from '@shared/scene/model.js'

const MOST_BYTES = 100 * 1024 * 1024
const MOST_READ = 1000000 // triangles
const AIM = 16000 // triangles it is made of: a chair of the list has 1000, a plant 5000
const PICTURED = 12 // looks with pictures of their own: the largest, the others in the colour theirs come to
const SIDE = { colour: 1024, normal: 512, rough: 256, glow: 512 }
const ASK_GLB = 'Save it as GLB, which has everything in one file.'

const no = says => { throw Object.assign(new Error(says), { says }) }

/** The file as three.js has it. Anything it points to elsewhere isn't fetched. */
async function open(file) {
  const name = file.name.toLowerCase()
  if (/\.(zip|rar|7z)$/.test(name)) no('That is a packed folder. Open it and pick the GLB file in it.')
  if (/\.(obj|fbx|stl|3ds|max|blend|skp|dae|usdz|3mf|step|stp|dwg|dxf|ply)$/.test(name)) no('This takes GLB files. Open it in the program it was made with, or in Blender, and save it as GLB.')
  if (file.size > MOST_BYTES) no('That file is over 100 MB. Save it with fewer details or smaller pictures and try again.')
  const bytes = await file.arrayBuffer()
  const first = new TextDecoder('latin1').decode(new Uint8Array(bytes, 0, Math.min(200, bytes.byteLength)))
  const boxed = first.startsWith('glTF')
  if (!boxed && !first.trimStart().startsWith('{')) no('That isn\'t a GLB file.')
  let elsewhere = 0
  const manager = new THREE.LoadingManager()
  manager.setURLModifier(url => {
    if (/^(blob|data):/.test(url)) return url
    if (url.endsWith('draco_wasm_wrapper.js')) return dracoWrapper
    if (url.endsWith('draco_decoder.wasm')) return dracoWasm
    elsewhere += 1
    return 'data:,'
  })
  const draco = new DRACOLoader(manager).setDecoderPath('/').setWorkerLimit(1)
  try {
    const gltf = await new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, '/')
    return { scene: gltf.scene || gltf.scenes?.[0], elsewhere }
  } catch (e) {
    console.warn('The model can\'t be read', e)
    if (/KTX2/i.test(e?.message)) no('Its pictures are packed in a way that can\'t be opened here (KTX2). Save it with JPG or PNG pictures.')
    if (elsewhere) no('That file keeps its shapes in other files. ' + ASK_GLB)
    return no('That file can\'t be read as a 3D model. ' + ASK_GLB)
  } finally { draco.dispose() }
}

const linear = (hex, at = new THREE.Color()) => at.setHex(hex)
const onScreen = v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)))

/** A picture's colour all over, as a colour of light. */
function meanOf(texture) {
  const c = Object.assign(document.createElement('canvas'), { width: 16, height: 16 })
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(texture.image, 0, 0, 16, 16)
  const { data } = g.getImageData(0, 0, 16, 16)
  const [sum, one] = [new THREE.Color(0, 0, 0), new THREE.Color()]
  let n = 0
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 40) { sum.add(one.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace)); n += 1 }
  return n ? sum.multiplyScalar(1 / n) : new THREE.Color(1, 1, 1)
}

/** What a material is drawn in: its pictures and how it shines, not its colour, which its points carry. */
function lookOf(m) {
  const [rough, metal] = [m.isMeshStandardMaterial ? m.roughness : 1, m.isMeshStandardMaterial ? m.metalness : 0]
  const glows = m.emissive && m.emissiveIntensity > 0 && m.emissive.getHex() ? m.emissive.clone().multiplyScalar(Math.min(1, m.emissiveIntensity)).getHex() : 0
  const clear = m.transmission > 0.3 ? 0.3 : m.transparent && m.opacity < 0.98 ? Math.max(0.12, m.opacity) : 1
  const holes = !!m.map && clear === 1 && (m.alphaTest > 0 || m.transparent)
  const pictures = { colour: m.map, normal: m.normalMap, rough: m.roughnessMap || m.metalnessMap, glow: glows ? m.emissiveMap : null }
  return {
    pictures, holes, own: Object.values(pictures).some(Boolean),
    numbers: { roughness: +rough.toFixed(2), metalness: +metal.toFixed(2), ...(m.metalnessMap ? { metal: true } : {}), ...(glows ? { lit: glows } : {}), ...(clear < 1 ? { clear: +clear.toFixed(2) } : {}), ...(holes ? { cut: true } : {}), ...(m.side === THREE.DoubleSide ? { both: true } : {}) },
  }
}

/** One mesh as it stands in the model, in metres. */
function pieceOf(mesh, matrix) {
  const g = mesh.geometry
  const [place, ways, dyes] = [g.attributes.position, g.attributes.normal, g.attributes.color]
  const map = mesh.material.map || mesh.material.normalMap || mesh.material.roughnessMap || mesh.material.emissiveMap
  const spots = map && g.attributes[map.channel ? 'uv' + map.channel : 'uv']
  if (map?.matrixAutoUpdate) map.updateMatrix()
  const moved = mesh.isSkinnedMesh || (mesh.morphTargetInfluences || []).some(Boolean)
  const flips = matrix.determinant() < 0
  const read = Uint32Array.from({ length: Math.floor((g.index ? g.index.count : place.count) / 3) * 3 }, (_, i) => (g.index ? g.index.getX(i) : i))
  if (flips) for (let i = 0; i < read.length; i += 3) [read[i], read[i + 1]] = [read[i + 1], read[i]]
  // With no directions of its own it is flat: every triangle has its corners to itself.
  const flat = !ways || moved
  const from = flat ? read : null
  const points = flat ? read.length : place.count
  const out = { points, at: new Float32Array(points * 3), normal: new Float32Array(points * 3), uv: new Float32Array(points * 2), dye: new Uint8Array(points * 3), index: flat ? Uint32Array.from({ length: points }, (_, i) => i) : read }
  const [v, uv, turn] = [new THREE.Vector3(), new THREE.Vector2(), new THREE.Matrix3().getNormalMatrix(matrix)]
  const colour = mesh.material.color || linear(0xffffff)
  for (let i = 0; i < points; i += 1) {
    const p = from ? from[i] : i
    if (moved) mesh.getVertexPosition(p, v); else v.fromBufferAttribute(place, p)
    v.applyMatrix4(matrix).toArray(out.at, i * 3)
    if (!flat) v.fromBufferAttribute(ways, p).applyMatrix3(turn).normalize().toArray(out.normal, i * 3)
    if (spots) uv.fromBufferAttribute(spots, p).applyMatrix3(map.matrix).toArray(out.uv, i * 2)
    out.dye[i * 3] = onScreen(colour.r * (dyes ? dyes.getX(p) : 1))
    out.dye[i * 3 + 1] = onScreen(colour.g * (dyes ? dyes.getY(p) : 1))
    out.dye[i * 3 + 2] = onScreen(colour.b * (dyes ? dyes.getZ(p) : 1))
  }
  if (flat) {
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()]
    for (let i = 0; i < points; i += 3) {
      const o = v.fromArray(out.at, i * 3)
      a.fromArray(out.at, i * 3 + 3).sub(o); b.fromArray(out.at, i * 3 + 6).sub(o)
      a.cross(b).normalize()
      for (let k = 0; k < 3; k += 1) a.toArray(out.normal, (i + k) * 3)
    }
  }
  return out
}

function joined(list) {
  if (list.length === 1) return list[0]
  const points = list.reduce((n, p) => n + p.points, 0)
  const out = { points, at: new Float32Array(points * 3), normal: new Float32Array(points * 3), uv: new Float32Array(points * 2), dye: new Uint8Array(points * 3), index: new Uint32Array(list.reduce((n, p) => n + p.index.length, 0)) }
  let [at, i] = [0, 0]
  for (const p of list) {
    out.at.set(p.at, at * 3); out.normal.set(p.normal, at * 3); out.uv.set(p.uv, at * 2); out.dye.set(p.dye, at * 3)
    for (const n of p.index) { out.index[i] = n + at; i += 1 }
    at += p.points
  }
  return out
}

/** The points named by a list of triangles, each once, in the order they come. */
function only(p, index) {
  const to = new Int32Array(p.points).fill(-1)
  const keep = []
  const faces = index.map(i => { if (to[i] < 0) { to[i] = keep.length; keep.push(i) } return to[i] })
  const pick = (list, n) => { const out = new list.constructor(keep.length * n); keep.forEach((from, i) => { for (let k = 0; k < n; k += 1) out[i * n + k] = list[from * n + k] }); return out }
  return { points: keep.length, at: pick(p.at, 3), normal: pick(p.normal, 3), uv: pick(p.uv, 2), dye: pick(p.dye, 3), index: faces }
}

/** Points that are the same once, or nothing can be made simpler over the seams between them. */
function welded(p, size) {
  const N = 11
  const far = Math.max(...size) || 1
  const rows = new Int32Array(p.points * N)
  for (let i = 0; i < p.points; i += 1) {
    for (let k = 0; k < 3; k += 1) {
      rows[i * N + k] = Math.round(p.at[i * 3 + k] / far * 60000)
      rows[i * N + 3 + k] = Math.round(p.normal[i * 3 + k] * 40)
      rows[i * N + 6 + k] = p.dye[i * 3 + k]
    }
    for (let k = 0; k < 2; k += 1) rows[i * N + 9 + k] = Math.round(p.uv[i * 2 + k] * 4096)
  }
  const long = 2 ** Math.ceil(Math.log2(p.points * 2 + 2))
  const table = new Int32Array(long).fill(-1)
  const to = new Uint32Array(p.points)
  for (let i = 0; i < p.points; i += 1) {
    let h = 2166136261
    for (let k = 0; k < N; k += 1) h = Math.imul(h ^ rows[i * N + k], 16777619)
    let slot = (h ^ (h >>> 15)) & (long - 1)
    for (;;) {
      const other = table[slot]
      if (other < 0) { table[slot] = i; to[i] = i; break }
      let k = 0
      while (k < N && rows[other * N + k] === rows[i * N + k]) k += 1
      if (k === N) { to[i] = other; break }
      slot = (slot + 1) & (long - 1)
    }
  }
  const index = []
  for (let i = 0; i < p.index.length; i += 3) {
    const [a, b, c] = [to[p.index[i]], to[p.index[i + 1]], to[p.index[i + 2]]]
    if (a !== b && b !== c && a !== c) index.push(a, b, c)
  }
  return only(p, Uint32Array.from(index))
}

/** Fewer triangles in the same shape; of loose crumbs, a shape round them. */
function fewer(p, most) {
  if (p.index.length / 3 <= most) return p
  const extra = new Float32Array(p.points * 8)
  for (let i = 0; i < p.points; i += 1) {
    for (let k = 0; k < 3; k += 1) { extra[i * 8 + k] = p.normal[i * 3 + k]; extra[i * 8 + 3 + k] = p.dye[i * 3 + k] / 255 }
    for (let k = 0; k < 2; k += 1) extra[i * 8 + 6 + k] = p.uv[i * 2 + k]
  }
  const weights = [0.3, 0.3, 0.3, 0.5, 0.5, 0.5, 0.5, 0.5]
  for (const [error, flags] of [[0.01, ['Prune']], [0.03, ['Prune', 'Permissive']], [0.08, ['Prune', 'Permissive']]]) {
    const [index] = MeshoptSimplifier.simplifyWithAttributes(p.index, p.at, 3, extra, 8, weights, null, most * 3, error, flags)
    if (index.length && index.length / 3 <= most * 1.15) return only(p, index)
  }
  const [index] = MeshoptSimplifier.simplifySloppy(p.index, p.at, 3, null, most * 3, 0.3)
  return index.length ? only(p, index) : p
}

/** A picture's bytes, no larger than it is seen. */
async function drawn(texture, side, holes) {
  const { image } = texture
  const [w, h] = [image.width, image.height]
  const k = Math.min(1, side / Math.max(w, h))
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(4, Math.round(w * k)), height: Math.max(4, Math.round(h * k)) })
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.drawImage(image, 0, 0, c.width, c.height)
  const blob = await new Promise((ok, fail) => { c.toBlob(b => (b ? ok(b) : fail(new Error('A picture of it couldn\'t be made ready.'))), holes ? 'image/png' : 'image/jpeg', 0.9) })
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * A model file made small: { size (metres, as the file has it), sets, looks, faces, before (triangles in the
 * file), missing (a picture of it is in another file) }. An Error with `says` is for whoever picked it.
 */
export async function readModel(file) {
  const [{ scene, elsewhere }] = await Promise.all([open(file), MeshoptSimplifier.ready])
  if (!scene) no('There is nothing in that file to draw.')
  scene.updateMatrixWorld(true)
  const meshes = []
  scene.traverseVisible(o => { if (o.isMesh && o.geometry.attributes.position && !Array.isArray(o.material)) meshes.push(o) })
  const times = o => (o.isInstancedMesh ? o.count : 1)
  const before = meshes.reduce((n, o) => n + (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 * times(o), 0)
  if (!before) no('There is nothing in that file to draw.')
  if (before > MOST_READ) no('That model has over a million triangles. Save it with fewer details and try again.')

  // What is drawn alike is one, whichever pieces of the model it is.
  const looks = new Map()
  for (const o of meshes) {
    const look = lookOf(o.material)
    const { pictures: p, numbers: n } = look
    const key = look.own ? JSON.stringify([...Object.values(p).map(t => t?.source.uuid), n]) : 'plain' + JSON.stringify({ ...n, roughness: Math.round(n.roughness * 4), metalness: Math.round(n.metalness * 2) })
    if (!looks.has(key)) looks.set(key, { ...look, pieces: [] })
    for (let i = 0; i < times(o); i += 1) {
      const matrix = o.matrixWorld.clone()
      if (o.isInstancedMesh) { const own = new THREE.Matrix4(); o.getMatrixAt(i, own); matrix.multiply(own) }
      looks.get(key).pieces.push(pieceOf(o, matrix))
    }
  }
  const all = [...looks.values()].map(({ pieces, ...l }) => ({ ...l, shape: joined(pieces) })).sort((a, b) => b.shape.index.length - a.shape.index.length)
  const [low, high] = [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]]
  for (const { shape } of all) for (const i of shape.index) for (let k = 0; k < 3; k += 1) { low[k] = Math.min(low[k], shape.at[i * 3 + k]); high[k] = Math.max(high[k], shape.at[i * 3 + k]) }
  const size = high.map((v, k) => v - low[k])
  if (!size.every(Number.isFinite) || !(Math.max(...size) > 0)) no('The shapes in that file can\'t be drawn.')

  // Past so many looks, those with the least to see become plain ones, in the colour of their picture.
  const kept = []
  for (const l of all) {
    if (l.own && kept.filter(x => x.own).length >= PICTURED) {
      const c = l.pictures.colour ? meanOf(l.pictures.colour) : linear(0xffffff)
      const { dye } = l.shape
      for (let i = 0; i < dye.length; i += 1) dye[i] = onScreen(new THREE.Color().setRGB(dye[i] / 255, 0, 0, THREE.SRGBColorSpace).r * [c.r, c.g, c.b][i % 3])
      const { metal, cut, lit, ...numbers } = l.numbers
      Object.assign(l, { own: false, pictures: {}, numbers })
    }
    const same = !l.own && kept.find(x => !x.own && (kept.length > 20 || (Math.abs(x.numbers.roughness - l.numbers.roughness) < 0.3 && Math.abs(x.numbers.metalness - l.numbers.metalness) < 0.5 && x.numbers.lit === l.numbers.lit && x.numbers.clear === l.numbers.clear)))
    if (same) same.shape = joined([same.shape, l.shape])
    else kept.push(l)
  }

  const shapes = kept.map(l => ({ ...l, shape: welded(l.shape, size) })).filter(l => l.shape.index.length)
  const total = shapes.reduce((n, l) => n + l.shape.index.length / 3, 0)
  const sets = []
  const out = []
  const pictures = new Map()
  const many = shapes.filter(l => l.own).length > 3
  for (const l of shapes) {
    const p = total <= AIM ? l.shape : fewer(l.shape, Math.max(40, Math.round(AIM * l.shape.index.length / 3 / total)))
    const look = { ...l.numbers }
    for (const [k, t] of Object.entries(l.pictures)) {
      if (!t?.image?.width) continue
      const side = many ? SIDE[k] / 2 : SIDE[k]
      const key = t.source.uuid + k + (l.holes ? ' holes' : '')
      if (!pictures.has(key)) pictures.set(key, drawn(t, side, l.holes && k === 'colour'))
      look[k] = await pictures.get(key)
    }
    if (!look.rough) delete look.metal
    out.push(look)
    sets.push({ look: out.length - 1, ...p, pictured: PICTURES.some(k => look[k]) })
  }
  const faces = sets.reduce((n, s) => n + s.index.length / 3, 0)
  if (!sets.length || faces > MAX_FACES || sets.some(s => s.points > 65535)) no('That model has more detail than can be drawn here. Save it with fewer details and try again.')
  return { size, low, sets, looks: out, faces, before: Math.round(before), missing: elsewhere > 0 }
}

// Which way it stands: for each of its new sides (right, up, front), which of the file's it is and its sign.
export const AS_IS = [[0, 1], [1, 1], [2, 1]]
const back = ([axis, sign]) => [axis, -sign]
/** Turned a quarter, and tipped a quarter back, so that what was its front is its top (a file whose up is another side). */
export const turnedOn = ([x, y, z]) => [z, y, back(x)]
export const stoodUp = ([x, y, z]) => [x, z, back(y)]

/** The bytes of a model that was read, standing that way: { bytes, size }, size in metres. */
export function stood(model, stands = AS_IS) {
  const way = v => stands.map(([axis, sign]) => sign * v[axis])
  const [a, b] = [way(model.low), way(model.low.map((v, k) => v + model.size[k]))]
  const low = a.map((v, k) => Math.min(v, b[k]))
  const size = a.map((v, k) => Math.max(1e-5, Math.abs(v - b[k])))
  const sets = model.sets.map(s => {
    const at = new Uint16Array(s.points * 3)
    const normal = new Int8Array(s.points * 2)
    for (let i = 0; i < s.points; i += 1) {
      const p = way([s.at[i * 3], s.at[i * 3 + 1], s.at[i * 3 + 2]])
      for (let k = 0; k < 3; k += 1) at[i * 3 + k] = Math.round(Math.min(1, Math.max(0, (p[k] - low[k]) / size[k])) * 65535)
      let [x, y, z] = way([s.normal[i * 3], s.normal[i * 3 + 1], s.normal[i * 3 + 2]])
      const long = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1
      x /= long; y /= long
      if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
      normal.set([Math.round(x * 127), Math.round(y * 127)], i * 2)
    }
    let [u1, v1, u2, v2] = [1e9, 1e9, -1e9, -1e9]
    for (let i = 0; i < s.points; i += 1) { u1 = Math.min(u1, s.uv[i * 2]); u2 = Math.max(u2, s.uv[i * 2]); v1 = Math.min(v1, s.uv[i * 2 + 1]); v2 = Math.max(v2, s.uv[i * 2 + 1]) }
    const uv = [u1, v1, u2 - u1 || 1, v2 - v1 || 1]
    const one = s.dye.every((v, i) => v === s.dye[i % 3])
    return {
      look: s.look, at, normal, index: Uint16Array.from(s.index),
      ...(s.pictured ? { uv, where: Uint16Array.from(s.uv, (v, i) => Math.round((v - uv[i % 2]) / uv[2 + i % 2] * 65535)) } : {}),
      ...(one ? { paint: s.dye[0] * 65536 + s.dye[1] * 256 + s.dye[2] } : { dye: s.dye }),
    }
  })
  return { bytes: packModel({ size, looks: model.looks, sets }), size }
}
