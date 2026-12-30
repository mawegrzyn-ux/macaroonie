// What comes from files, each fetched once a page, only when a plan has it, and asked
// for by a name: a thing (../things/files, made by ../things/make/make.mjs) by its kind,
// a surface (../things/surfaces, by make/surfaces.mjs) as 'stuff:oak', a picture of
// the group's own as 'picture:<address>', a 3D model of its own as 'own:<id>'
// (shared/scene/model.js), which only the page, signed in, can fetch. For a thing: A file is a head in JSON, then
// its shapes and its pictures. Until one is here its thing is a plain box
// (kinds.js), and one that can't be fetched stays that.

import * as THREE from 'three'

const FILES = Object.fromEntries(Object.entries(import.meta.glob('../things/files/*.bin', { eager: true, query: '?url', import: 'default' })).map(([p, url]) => [p.match(/([^/]+)\.bin$/)[1], url]))
const PICTURES = import.meta.glob('../things/surfaces/*.webp', { eager: true, query: '?url', import: 'default' })
const here = new Map() // name: what is in it, or null when it can't be had
const coming = new Map()

export const isModel = kind => Object.hasOwn(FILES, kind)
/** Where a surface's picture is, for a swatch. */
export const surfaceUrl = name => PICTURES[`../things/surfaces/${name}-colour.webp`]
/** What is in a file: undefined while it isn't here, null when it can't be had. */
export const modelOf = name => here.get(name)

async function read(buffer) {
  const long = new DataView(buffer).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, long)))
  const from = 4 + long
  // Those made ready in the browser aren't webp yet.
  const sort = first => (first === 0xff ? 'image/jpeg' : first === 0x89 ? 'image/png' : 'image/webp')
  const image = at => { const bytes = at && new Uint8Array(buffer, from + at[0], at[1]); return bytes && createImageBitmap(new Blob([bytes], { type: sort(bytes[0]) }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) }
  const looks = await Promise.all(head.looks.map(async l => { const [colour, normal, rough, glow] = await Promise.all([image(l.colour), image(l.normal), image(l.rough), image(l.glow)]); return { ...l, colour, normal, rough, glow } }))
  const sets = head.sets.map(s => {
    const [at, folded, where] = [new Uint16Array(buffer, from + s.at, s.points * 3), new Int8Array(buffer, from + s.normal, s.points * 2), s.where === undefined ? null : new Uint16Array(buffer, from + s.where, s.points * 2)]
    const [place, normal, uv] = [new Float32Array(s.points * 3), new Float32Array(s.points * 3), new Float32Array(s.points * 2)]
    for (let i = 0; i < s.points; i += 1) {
      for (let k = 0; k < 3; k += 1) place[i * 3 + k] = (at[i * 3 + k] / 65535 - (k === 1 ? 0 : 0.5)) * head.size[k]
      let [x, y] = [folded[i * 2] / 127, folded[i * 2 + 1] / 127]
      const z = 1 - Math.abs(x) - Math.abs(y)
      if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]
      const l = Math.hypot(x, y, z) || 1
      normal.set([x / l, y / l, z / l], i * 3)
      if (where) for (let k = 0; k < 2; k += 1) uv[i * 2 + k] = s.uv[k] + where[i * 2 + k] / 65535 * s.uv[2 + k]
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(place, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, from + s.index, s.faces * 3), 1))
    if (s.dye !== undefined) {
      const dye = new Uint8Array(buffer, from + s.dye, s.points * 3)
      const colour = new THREE.Color()
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(s.points * 3), 3))
      for (let i = 0; i < s.points; i += 1) colour.setRGB(dye[i * 3] / 255, dye[i * 3 + 1] / 255, dye[i * 3 + 2] / 255, THREE.SRGBColorSpace).toArray(geometry.attributes.color.array, i * 3)
    }
    return { part: s.part, look: s.look, light: s.light, paint: s.paint, dyes: s.dye !== undefined, geometry }
  })
  return { size: head.size, looks, sets }
}

const image = (src, any) => new Promise((done, fail) => { const i = new Image(); if (any) i.crossOrigin = 'anonymous'; i.onload = () => done(i); i.onerror = () => fail(new Error('it isn\'t there')); i.src = src })
async function surface(name) {
  const [colour, normal, rough] = await Promise.all(['colour', 'normal', 'rough'].map(k => image(PICTURES[`../things/surfaces/${name}-${k}.webp`])))
  return { colour, normal, rough }
}
/** A picture no larger than it is seen, and whether it is see-through somewhere (a logo cut out). */
async function picture(url) {
  const i = await image(url, true)
  // A drawing may have no size of its own.
  const [w, h] = [i.naturalWidth || 1024, i.naturalHeight || 1024]
  const k = Math.min(1, 1024 / Math.max(w, h))
  const c = document.createElement('canvas')
  Object.assign(c, { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) })
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(i, 0, 0, c.width, c.height)
  const { data } = g.getImageData(0, 0, c.width, c.height)
  let clear = false
  for (let p = 3; p < data.length && !clear; p += 4 * 7) clear = data[p] < 250
  return { canvas: c, shape: w / h, clear }
}
let fetchOwn = null
/** How a group's own model is had: (id) => its bytes. The page says it, as it is the one signed in. */
export const ownModels = how => { fetchOwn = how }
/** One made on this page, by an id of its own until it is kept. */
export async function putModel(id, bytes) { here.set('own:' + id, await read(bytes.buffer)) }
export const dropModel = id => here.delete('own:' + id)
/** A picture made on this page, by an address of its own until it is kept. */
export function putPicture(url, canvas) { here.set('picture:' + url, { canvas, shape: canvas.width / canvas.height, clear: true }) }
export const dropPicture = url => here.delete('picture:' + url)
const load = name => {
  if (name.startsWith('own:')) return fetchOwn ? fetchOwn(name.slice(4)).then(read) : Promise.reject(new Error('nobody to ask'))
  if (name.startsWith('stuff:')) return surface(name.slice(6))
  if (name.startsWith('picture:')) return picture(name.slice(8))
  return fetch(FILES[name]).then(a => { if (!a.ok) throw new Error(a.status); return a.arrayBuffer() }).then(read)
}

/** Fetches the named ones not here yet: the names that came. One that can't be had is asked for once. */
export async function fetchModels(names) {
  const came = await Promise.all(names.filter(n => !here.has(n)).map(name => {
    if (!coming.has(name)) coming.set(name, load(name).then(m => { here.set(name, m); return name }, e => { console.warn('Something for the picture didn\'t come: ' + name.split(':')[0] + ' (' + e.message + ')'); here.set(name, null); return null }))
    return coming.get(name)
  }))
  return came.filter(Boolean)
}
