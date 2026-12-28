// The things that come from files (../things/files, made by ../things/make/make.mjs):
// each fetched once a page, only when a plan has it. A file is a head in JSON, then
// its shapes and its pictures. Until one is here its thing is a plain box
// (kinds.js), and one that can't be fetched stays that.

import * as THREE from 'three'

const FILES = Object.fromEntries(Object.entries(import.meta.glob('../things/files/*.bin', { eager: true, query: '?url', import: 'default' })).map(([p, url]) => [p.match(/([^/]+)\.bin$/)[1], url]))
const here = new Map() // name: what is in it, or null when it can't be had
const coming = new Map()

export const isModel = kind => Object.hasOwn(FILES, kind)
/** What is in a file, or undefined while it isn't here. */
export const modelOf = name => here.get(name)

async function read(buffer) {
  const long = new DataView(buffer).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, long)))
  const from = 4 + long
  const image = at => at && createImageBitmap(new Blob([new Uint8Array(buffer, from + at[0], at[1])], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const looks = await Promise.all(head.looks.map(async l => { const [colour, normal, rough] = await Promise.all([image(l.colour), image(l.normal), image(l.rough)]); return { ...l, colour, normal, rough } }))
  const sets = head.sets.map(s => {
    const [at, folded, where] = [new Uint16Array(buffer, from + s.at, s.points * 3), new Int8Array(buffer, from + s.normal, s.points * 2), new Uint16Array(buffer, from + s.where, s.points * 2)]
    const [place, normal, uv] = [new Float32Array(s.points * 3), new Float32Array(s.points * 3), new Float32Array(s.points * 2)]
    for (let i = 0; i < s.points; i += 1) {
      for (let k = 0; k < 3; k += 1) place[i * 3 + k] = (at[i * 3 + k] / 65535 - (k === 1 ? 0 : 0.5)) * head.size[k]
      let [x, y] = [folded[i * 2] / 127, folded[i * 2 + 1] / 127]
      const z = 1 - Math.abs(x) - Math.abs(y)
      if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
      const l = Math.hypot(x, y, z) || 1
      normal.set([x / l, y / l, z / l], i * 3)
      for (let k = 0; k < 2; k += 1) uv[i * 2 + k] = s.uv[k] + where[i * 2 + k] / 65535 * s.uv[2 + k]
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(place, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, from + s.index, s.faces * 3), 1))
    return { part: s.part, look: s.look, light: s.light, geometry }
  })
  return { size: head.size, looks, sets }
}

/** Fetches the named ones not here yet: the names that came. */
export async function fetchModels(names) {
  const came = await Promise.all(names.filter(n => !here.has(n)).map(name => {
    if (!coming.has(name)) coming.set(name, fetch(FILES[name]).then(a => { if (!a.ok) throw new Error(a.status); return a.arrayBuffer() }).then(read).then(m => { here.set(name, m); return name }, e => { console.warn('A thing for the picture didn\'t come: ' + name + ' (' + e.message + ')'); coming.delete(name); return null }))
    return coming.get(name)
  }))
  return came.filter(Boolean)
}
