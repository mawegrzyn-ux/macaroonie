// The people of the live restaurant as they come: shapes in people.bin, pictures in
// skins.webp, cloth.webp and veil.webp, all made by make/make.py from MakeHuman's
// free (CC0) shapes (docs/RESTAURANT_SCENE.md 10). Fetched when a scene opens: until
// they are here nobody is drawn.

import * as THREE from 'three'
import layers from './layers.json'
import shapes from './people.bin?url'
import skins from './skins.webp'
import cloth from './cloth.webp'
import veil from './veil.webp'

const SIDE = 512 // a layer's points each way
const ROW = 8 // layers in a row of a picture file

async function unpack(url) {
  const answer = await fetch(url)
  if (!answer.ok) throw new Error('people: ' + answer.status)
  return new Response(answer.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()
}

const APRON = 5 // its dye (DYES in make.py)
const SKIRTS = ['skirtL', 'skirtR']
/** Below the hips an apron hangs from two bones of its own (person.js), a side each: on the thighs themselves it let them through. */
function hang({ points, at }, place, mark, bones, shares, names) {
  const waist = at.thighL[1] + 0.05
  const [pelvis, left, right] = ['pelvis', ...SKIRTS].map(b => names.indexOf(b))
  for (let i = 0; i < points; i += 1) {
    const [x, y] = [place[i * 3], place[i * 3 + 1]]
    if (mark[i * 4 + 1] !== APRON || y > waist) continue
    const k = Math.max(0, Math.min(1, x / 0.16 + 0.5))
    const side = k * k * (3 - 2 * k)
    const low = Math.min(1, (waist - y) / 0.05)
    const [a, b] = [Math.round(255 * low * side), Math.round(255 * low * (1 - side))]
    bones.set([pelvis, left, right, 0], i * 4)
    shares.set([255 - a - b, a, b, 0], i * 4)
  }
}

function read(buffer) {
  const long = new DataView(buffer).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, long)))
  const from = 4 + long
  const names = [...head.bones, ...SKIRTS]
  const people = head.people.map(p => {
    let at = from + p.start
    // Each figure of a point lies apart from the others: they are put side by side again.
    const take = (Kind, n, each) => {
      const out = new Kind(n * each)
      for (let k = 0; k < each; k += 1) {
        const line = new Kind(buffer.slice(at, at + n * Kind.BYTES_PER_ELEMENT))
        for (let i = 0; i < n; i += 1) out[i * each + k] = line[i]
        at += n * Kind.BYTES_PER_ELEMENT
      }
      at += -(at - from) & 3
      return out
    }
    const [v, n, uv, bones, shares, mark, rough, faces] = [take(Uint16Array, p.points, 3), take(Int8Array, p.points, 2), take(Uint16Array, p.points, 2), take(Uint8Array, p.points, 4), take(Uint8Array, p.points, 4), take(Uint8Array, p.points, 4), take(Uint8Array, p.points, 1), take(Uint16Array, p.faces, 3)]
    const place = new Float32Array(p.points * 3)
    const normal = new Float32Array(p.points * 3)
    for (let i = 0; i < p.points; i += 1) {
      for (let k = 0; k < 3; k += 1) place[i * 3 + k] = p.low[k] + v[i * 3 + k] / 65535 * p.size[k]
      // A direction folded onto a square.
      let [x, y] = [n[i * 2] / 127, n[i * 2 + 1] / 127]
      const z = 1 - Math.abs(x) - Math.abs(y)
      if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
      const l = Math.hypot(x, y, z) || 1
      normal.set([x / l, y / l, z / l], i * 3)
    }
    for (const [b, x] of [[SKIRTS[0], 0.09], [SKIRTS[1], -0.09]]) { p.at[b] = [x, p.at.thighL[1] + 0.05, p.at.pelvis[2] + 0.07]; p.way[b] = [1, 0, 0, 0, 1, 0, 0, 0, 1] }
    hang(p, place, mark, bones, shares, names)
    const attributes = {
      position: new THREE.BufferAttribute(place, 3), normal: new THREE.BufferAttribute(normal, 3), uv: new THREE.BufferAttribute(uv, 2, true),
      skinIndex: new THREE.BufferAttribute(bones, 4), skinWeight: new THREE.BufferAttribute(shares, 4, true), mark: new THREE.BufferAttribute(mark, 4),
    }
    return { ...p, attributes, mark, rough, faces, worn: new Map() }
  })
  return { bones: names, people }
}

const image = src => new Promise((done, fail) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => fail(new Error('people: a picture is missing')); i.src = src })

/** Every layer one above the other; how much there is of each point (hair, brows, lashes) in its fourth figure. */
async function paint() {
  const [colours, greys, veils] = await Promise.all([image(skins), image(cloth), image(veil)])
  const c = document.createElement('canvas')
  c.width = c.height = SIDE
  const g = c.getContext('2d', { willReadFrequently: true })
  const tile = (from, n) => { g.drawImage(from, -(n % ROW) * SIDE, -Math.floor(n / ROW) * SIDE); return g.getImageData(0, 0, SIDE, SIDE).data }
  const all = new Uint8Array(layers.length * SIDE * SIDE * 4)
  layers.forEach(([grey, n, over], i) => {
    const at = i * SIDE * SIDE * 4
    all.set(tile(grey ? greys : colours, n), at)
    if (over < 0) return
    const v = tile(veils, over)
    for (let k = 0; k < v.length; k += 4) all[at + k + 3] = v[k]
  })
  const t = new THREE.DataArrayTexture(all, SIDE, SIDE, layers.length)
  Object.assign(t, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4, needsUpdate: true })
  // On the graphics card they are 60 MB: not kept here as well.
  t.onUpdate = () => { t.image.data = null; t.onUpdate = null }
  return t
}

let coming = null
/** { bones, people, pictures }: the shapes are the same for every scene of the page, the pictures are the caller's to let go. A failed fetch is tried again by the next scene. */
export async function folk() {
  coming ||= unpack(shapes).then(read).catch(e => { coming = null; throw e })
  const [all, pictures] = await Promise.all([coming, paint()])
  return { ...all, pictures }
}
