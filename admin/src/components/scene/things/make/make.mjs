// Makes the things that come from files (things/files/*.bin) and their register
// (things/register.json) from free models: see README.md beside this. Run by hand on
// a developer's computer, never by the page or the build.
//
//   node make.mjs <downloads> <tools> [name ...]

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const [downloads, tools, ...only] = process.argv.slice(2)
if (!downloads || !tools) { console.log('node make.mjs <downloads> <tools> [name ...]'); process.exit(1) }
const need = createRequire(path.resolve(tools, 'x.js'))
const from = async name => import(pathToFileURL(need.resolve(name)))
const { NodeIO } = await from('@gltf-transform/core')
const { MeshoptSimplifier } = await from('meshoptimizer')
const sharp = need('sharp')
await MeshoptSimplifier.ready

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FILES = path.join(HERE, '../files')
const REGISTER = path.join(HERE, '../register.json')
const READ_ON = '2026-12-28'

// `cut`: how the pieces of it are told apart, from its node and material and where a triangle's
// middle is (metres, y up). A part is what may have a colour of its own; null leaves the triangle out.
const all = part => () => part
const THINGS = {
  paddedChair: { source: 'dining_chair_02', most: 1000, cut: (n, m, [, y]) => (y < 0.32 ? 'frame' : 'seat') },
  woodenChair: { source: 'painted_wooden_chair_01', most: 1000, cut: all('all') },
  plasticChair: { source: 'plastic_monobloc_chair_01', most: 1000, cut: all('all') },
  armchair: { source: 'modern_arm_chair_01', most: 1500, cut: (n, m) => (/pillow/.test(m) ? 'seat' : 'frame') },
  highStool: { source: 'metal_stool_03', most: 1000, cut: (n, m, [, y]) => (y > 0.655 ? 'seat' : 'frame') },
  roundStool: { source: 'metal_stool_01', most: 1000, cut: (n, m, [, y]) => (y > 0.785 ? 'seat' : 'frame') },
  tallPlant: { source: 'potted_plant_01', most: 5600, share: { leaves: 4300, stem: 500, pebbles: 300, pot: 500 }, cut: (n) => (/_pot$/.test(n) ? 'pot' : 'plant') },
  leafyPlant: { source: 'potted_plant_02', most: 4000, share: { leaves: 3100, dirt: 300, pot: 600 }, cut: (n) => (/_pot$/.test(n) ? 'pot' : 'plant') },
  smallPlant: { source: 'potted_plant_04', most: 2500, cut: (n) => (/_pot$/.test(n) ? 'pot' : 'plant') },
  // Its cable and the cup on the ceiling are drawn in code, as long as the room is high.
  globeLamp: { source: 'modern_ceiling_lamp_01', most: 1800, cut: (n, m, [, y]) => (/globe/.test(m) || y > 0.62 ? null : /glass/.test(m) ? 'globe' : 'frame') },
}
const SIDE = { colour: 512, normal: 512, rough: 256 }

const count = p => (p.getIndices() || p.getAttribute('POSITION')).getCount() / 3

/** Fewer triangles in the same shape; of loose crumbs, a shape round them. */
function fewer(at, faces, most) {
  if (faces.length / 3 <= most) return faces
  for (const error of [0.004, 0.015, 0.05]) {
    const [out] = MeshoptSimplifier.simplify(faces, at, 3, Math.floor(most) * 3, error, [])
    if (out.length / 3 <= most * 1.1) return out
  }
  return MeshoptSimplifier.simplifySloppy(faces, at, 3, null, Math.floor(most) * 3, 0.2)[0]
}

/** Points that are the same once, or nothing can be made simpler over the seams between them. */
function welded(at, normal, uv, faces) {
  const seen = new Map()
  const to = new Uint32Array(at.length / 3)
  const keep = []
  for (let i = 0; i < to.length; i += 1) {
    const key = [...at.slice(i * 3, i * 3 + 3).map(v => Math.round(v * 1e5)), ...normal.slice(i * 3, i * 3 + 3).map(v => Math.round(v * 50)), ...uv.slice(i * 2, i * 2 + 2).map(v => Math.round(v * 4096))].join()
    if (!seen.has(key)) { seen.set(key, keep.length); keep.push(i) }
    to[i] = seen.get(key)
  }
  const pick = (list, n) => Float32Array.from(keep.flatMap(i => Array.from(list.slice(i * n, i * n + n))))
  return { at: pick(at, 3), normal: pick(normal, 3), uv: pick(uv, 2), faces: Uint32Array.from(faces, i => to[i]) }
}

/** One piece of the model, turned and placed as its node says. */
function pieceOf(node, p) {
  const M = node.getWorldMatrix()
  const [a, n, t] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map(k => p.getAttribute(k))
  const points = a.getCount()
  const [at, normal, uv, v] = [new Float32Array(points * 3), new Float32Array(points * 3), new Float32Array(points * 2), []]
  for (let i = 0; i < points; i += 1) {
    a.getElement(i, v)
    for (let k = 0; k < 3; k += 1) at[i * 3 + k] = M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2] + M[12 + k]
    n.getElement(i, v)
    const w = [0, 1, 2].map(k => M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2])
    const l = Math.hypot(...w) || 1
    for (let k = 0; k < 3; k += 1) normal[i * 3 + k] = w[k] / l
    t.getElement(i, v)
    uv.set(v.slice(0, 2), i * 2)
  }
  const faces = p.getIndices() ? Uint32Array.from(p.getIndices().getArray()) : Uint32Array.from({ length: points }, (_, i) => i)
  return welded(at, normal, uv, faces)
}

async function make(name, { source, most, share, cut }) {
  const file = path.join(downloads, source, source + '.gltf')
  const doc = await new NodeIO().read(file)
  const pieces = doc.getRoot().listNodes().filter(n => n.getMesh()).flatMap(node => node.getMesh().listPrimitives().map(p => ({ node: node.getName(), material: p.getMaterial(), before: count(p), ...pieceOf(node, p) })))
  const before = pieces.reduce((n, p) => n + p.before, 0)
  const looks = []
  const sets = new Map() // part and look: its triangles, each a piece and three points
  for (const p of pieces) {
    const name = p.material.getName()
    const middle = i => [0, 1, 2].map(k => (p.at[p.faces[i] * 3 + k] + p.at[p.faces[i + 1] * 3 + k] + p.at[p.faces[i + 2] * 3 + k]) / 3)
    const parts = new Map()
    for (let i = 0; i < p.faces.length; i += 3) {
      const part = cut(p.node, name, middle(i))
      if (part) { if (!parts.has(part)) parts.set(part, []); parts.get(part).push(p.faces[i], p.faces[i + 1], p.faces[i + 2]) }
    }
    const kept = [...parts.values()].reduce((n, l) => n + l.length / 3, 0)
    const room = share ? share[Object.keys(share).find(k => p.node.endsWith(k))] : most * p.before / before * (p.before / kept)
    if (!kept) continue
    // Two materials with the same picture are drawn with one.
    const picture = p.material.getBaseColorTexture()
    if (!looks.some(m => m.getBaseColorTexture() === picture)) looks.push(p.material)
    for (const [part, faces] of parts) {
      const key = part + ':' + looks.findIndex(m => m.getBaseColorTexture() === picture)
      if (!sets.has(key)) sets.set(key, [])
      sets.get(key).push({ p, faces: fewer(p.at, Uint32Array.from(faces), Math.max(40, room * faces.length / 3 / kept)) })
    }
  }
  const used = [...sets.values()].flat()
  const [low, high] = [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]]
  for (const { p, faces } of used) for (const i of faces) for (let k = 0; k < 3; k += 1) { low[k] = Math.min(low[k], p.at[i * 3 + k]); high[k] = Math.max(high[k], p.at[i * 3 + k]) }
  // Its middle over the spot it stands on, its foot on the floor.
  const size = high.map((v, k) => v - low[k])

  const blocks = []
  let end = 0
  const put = view => { const b = Buffer.from(view.buffer ?? view, view.byteOffset ?? 0, view.byteLength); const start = end; blocks.push(b, Buffer.alloc(-b.length & 3)); end += b.length + (-b.length & 3); return [start, b.length] }
  const pictures = []
  const grey = []
  for (const m of looks) {
    const shrunk = async (t, side) => (t ? sharp(Buffer.from(t.getImage())).resize(side, side, { fit: 'fill' }).webp({ quality: 78 }).toBuffer() : null)
    const [colour, normal, rough] = await Promise.all([shrunk(m.getBaseColorTexture(), SIDE.colour), shrunk(m.getNormalTexture(), SIDE.normal), shrunk(m.getMetallicRoughnessTexture(), SIDE.rough)])
    const raw = await sharp(Buffer.from(m.getBaseColorTexture().getImage())).resize(128, 128, { fit: 'fill' }).removeAlpha().raw().toBuffer()
    grey.push(raw)
    pictures.push({ colour: put(colour), ...(normal ? { normal: put(normal) } : {}), ...(rough ? { rough: put(rough), metal: m.getMetallicFactor() > 0 } : {}), ...(m.getAlphaMode() === 'MASK' ? { cut: true } : {}) })
  }
  const linear = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const out = []
  let triangles = 0
  for (const [key, list] of sets) {
    const [part, look] = key.split(':')
    const [at, normal, uv, faces, seen] = [[], [], [], [], new Map()]
    for (const { p, faces: f } of list) for (const i of f) {
      const id = pieces.indexOf(p) + ':' + i
      if (!seen.has(id)) {
        seen.set(id, seen.size)
        for (let k = 0; k < 3; k += 1) at.push(Math.round((p.at[i * 3 + k] - low[k]) / size[k] * 65535))
        // A direction folded onto a square.
        let [x, y, z] = p.normal.slice(i * 3, i * 3 + 3)
        const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1
        x /= s; y /= s
        if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
        normal.push(Math.round(x * 127), Math.round(y * 127))
        uv.push(p.uv[i * 2], p.uv[i * 2 + 1])
      }
      faces.push(seen.get(id))
    }
    if (seen.size > 65535) throw new Error(name + ': too many points')
    const [u, v] = [0, 1].map(k => { const l = uv.filter((_, i) => i % 2 === k); return [l.reduce((a, b) => Math.min(a, b)), l.reduce((a, b) => Math.max(a, b))] })
    const span = [u, v].map(([a, b]) => b - a || 1)
    // How light it is by itself, so that a colour of one's own is as light as it was picked.
    let light = 0
    for (let i = 0; i < uv.length; i += 2) { const [x, y] = [0, 1].map(k => ((Math.floor(uv[i + k] * 128) % 128) + 128) % 128); const o = (y * 128 + x) * 3; light += [0.3, 0.59, 0.11].reduce((n, w, c) => n + w * linear(grey[look][o + c] / 255), 0) }
    out.push({ part, look: +look, points: seen.size, faces: faces.length / 3, light: +(light / seen.size).toFixed(4), uv: [u[0], v[0], ...span].map(x => +x.toFixed(5)),
      at: put(Uint16Array.from(at))[0], normal: put(Int8Array.from(normal))[0], where: put(Uint16Array.from(uv.map((x, i) => Math.round((x - [u, v][i % 2][0]) / span[i % 2] * 65535))))[0], index: put(Uint16Array.from(faces))[0] })
    triangles += faces.length / 3
  }
  const head = Buffer.from(JSON.stringify({ size: size.map(v => +v.toFixed(4)), looks: pictures, sets: out }))
  const pad = Buffer.alloc(-(head.length + 4) & 3, 32)
  const long = Buffer.alloc(4)
  long.writeUInt32LE(head.length + pad.length)
  const file2 = Buffer.concat([long, head, pad, ...blocks])
  fs.mkdirSync(FILES, { recursive: true })
  fs.writeFileSync(path.join(FILES, name + '.bin'), file2)
  const folder = path.join(downloads, source)
  const raw = createHash('sha256')
  for (const f of fs.readdirSync(folder, { recursive: true }).sort()) if (fs.statSync(path.join(folder, f)).isFile()) raw.update(fs.readFileSync(path.join(folder, f)))
  console.log(name, before, '->', triangles, Math.round(file2.length / 1024) + ' KB', size.map(v => Math.round(v * 1000)).join(' x '))
  return {
    name, file: name + '.bin', from: 'Poly Haven, ' + source, address: 'https://polyhaven.com/a/' + source, licence: 'CC0 1.0', licence_read: 'https://polyhaven.com/license', read_on: READ_ON,
    source_sha256: raw.digest('hex'), sha256: createHash('sha256').update(file2).digest('hex'), bytes: file2.length, triangles, size_mm: size.map(v => Math.round(v * 1000)),
    changed: 'Fewer triangles, smaller pictures, cut into parts that can be coloured',
  }
}

const was = fs.existsSync(REGISTER) ? JSON.parse(fs.readFileSync(REGISTER)) : []
const made = []
for (const [name, t] of Object.entries(THINGS)) made.push(only.length && !only.includes(name) ? was.find(e => e.name === name) : await make(name, t))
fs.writeFileSync(REGISTER, JSON.stringify(made.filter(Boolean), null, 1) + '\n')
