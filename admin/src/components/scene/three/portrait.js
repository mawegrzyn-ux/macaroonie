// One thing by itself in good light, as the live restaurant draws it: the
// pictures of the store designer's list (things/make/studio.js) and what Pepper
// built from a photo, to turn and look at before it is kept.

import * as THREE from 'three'
import { NEON_KIND } from '@shared/scene/neon.js'
import { makeMaterials } from './materials.js'
import { fetchModels } from './models.js'
import { buildRoom } from './room.js'
import { litScreen, reflected } from './world.js'

/** A renderer for them on a canvas. `keep`: the picture stays to be read from it. */
export function renderer3d(canvas, keep = false) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: keep })
  Object.assign(renderer, { toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.15 })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  return renderer
}

/** A level (onLevel()) with the thing alone in it, lit and ready: { look(shape, turn, tilt) gives { scene, camera }, dispose() }. */
export function sitting(level, mats, around, lit, { hangs = false, dark = false } = {}) {
  const room = buildRoom({ ...level, rooms: [], walls: [] }, mats)
  for (const s of room.slots) s.face.material = lit
  for (const f of [...room.devices.values()].flat()) f.material = lit
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(dark ? 0x9c9184 : 0xe9e2d6)
  scene.environment = around
  scene.environmentIntensity = 0.62
  scene.add(new THREE.HemisphereLight(0xdfe6f5, 0x9a8672, 0.9), room.group)
  // What is drawn, less the air: steam and glows reach further than the thing.
  const box = new THREE.Box3()
  room.group.remove(room.air.group)
  room.group.updateMatrixWorld(true)
  box.setFromObject(room.group)
  const [size, mid] = [box.getSize(new THREE.Vector3()), box.getCenter(new THREE.Vector3())]
  const r = size.length() / 2
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.3)
  sun.position.set(mid.x - r * 1.6, mid.y + r * 3, mid.z + r * 1.8)
  sun.target.position.copy(mid)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.normalBias = 0.01 * r
  Object.assign(sun.shadow.camera, { left: -r * 1.6, right: r * 1.6, top: r * 1.6, bottom: -r * 1.6, near: 0.01, far: r * 8 })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.16 }))
  floor.position.set(mid.x, box.min.y - 0.001, mid.z)
  floor.receiveShadow = true
  scene.add(sun, sun.target, ...(hangs ? [] : [floor]))
  const [usualTurn, usualTilt] = hangs ? [0.42, 0.16] : [0.62, 0.42]
  return {
    scene,
    box,
    look(shape, turn = usualTurn, tilt = usualTilt, fits = null) {
      // Nothing is nearer than this when the camera stays back: faces close to each other are told apart.
      const camera = new THREE.PerspectiveCamera(22, shape, fits ? Math.max(0.01, fits - r * 1.5) : 0.01, fits ? fits + r * 12 : 400)
      const way = new THREE.Vector3(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt))
      // As near as all its corners allow, or as far as it is asked to stay.
      let far = fits ?? r
      for (let k = 0; k < 60; k += 1) {
        camera.position.copy(mid).addScaledVector(way, far)
        camera.lookAt(mid)
        camera.updateMatrixWorld()
        const out = fits == null && [0, 1, 2, 3, 4, 5, 6, 7].some(c => { const p = new THREE.Vector3(c & 1 ? box.min.x : box.max.x, c & 2 ? box.min.y : box.max.y, c & 4 ? box.min.z : box.max.z).project(camera); return Math.abs(p.x) > 0.9 || Math.abs(p.y) > 0.88 || p.z > 1 })
        if (!out) break
        far *= 1.06
      }
      return { scene, camera }
    },
    /** How far the camera stays when it is turned round: nothing goes out of the picture from any side. */
    round: r / Math.sin(11 * Math.PI / 180) * 1.02,
    dispose() { room.dispose(); sun.shadow.map?.dispose(); floor.geometry.dispose(); floor.material.dispose() },
  }
}

const EACH = 620 // points of one view on the sheet
const EDGE = 44 // left free round it, for the numbers
/** What is seen from each side: the way the camera looks from, what is up, and what goes right and up in the picture [axis, way]. */
const SIDES = [
  ['From the front', [0, 0, 1], [0, 1, 0], [0, 1], [1, 1]],
  ['From its right side (the front is on the left)', [1, 0, 0], [0, 1, 0], [2, -1], [1, 1]],
  ['From above (the front is at the bottom)', [0, 1, 0], [0, 0, -1], [0, 1], [2, -1]],
]
/**
 * One thing from four sides on one picture, three of them flat with a line every so many millimetres: what
 * Pepper checks its own work on. `item` stands on a plan facing south; a JPEG's address once its surfaces came.
 */
export async function sheetOf(item, on, brand = null) {
  const canvas = document.createElement('canvas')
  const renderer = renderer3d(canvas, true)
  const mats = makeMaterials(renderer, brand)
  const target = reflected(renderer)
  const screen = litScreen()
  const lit = new THREE.MeshBasicMaterial({ map: screen })
  const level = { format: 2, level: 'g', high: 6, view: [0, 0, 1000, 1000], accent: 0x9a3222, rooms: [], walls: [], items: [item] }
  const set = () => sitting(level, mats, target.texture, lit, { hangs: on === 'wall' || on === 'ceiling' })
  let one = set()
  try {
    const missing = mats.wanted()
    if (missing.length && (await fetchModels(missing)).length) { one.dispose(); one = set() }
    one.scene.background = new THREE.Color(0xcfc8bc) // clear glass shows against it
    renderer.setPixelRatio(1)
    renderer.setSize(EACH, EACH, false)
    const page = Object.assign(document.createElement('canvas'), { width: EACH * 2, height: EACH * 2 })
    const g = page.getContext('2d')
    const [size, mid] = [one.box.getSize(new THREE.Vector3()), one.box.getCenter(new THREE.Vector3())]
    const half = Math.max(size.x, size.y, size.z) / 2 * EACH / (EACH - EDGE * 2)
    const every = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2].find(v => half * 2 / v <= 14) || 5
    const place = i => [(i % 2) * EACH, Math.floor(i / 2) * EACH]
    const say = (text, x, y, align = 'left') => { g.font = '600 15px sans-serif'; g.textAlign = align; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,0.92)'; g.strokeText(text, x, y); g.fillStyle = '#0a3f7a'; g.fillText(text, x, y) }
    SIDES.forEach(([name, from, up, right, high], i) => {
      const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, half * 12)
      camera.up.set(...up)
      camera.position.copy(mid).addScaledVector(new THREE.Vector3(...from), half * 6)
      camera.lookAt(mid)
      renderer.render(one.scene, camera)
      const [x0, y0] = place(i)
      g.drawImage(canvas, x0, y0, EACH, EACH)
      const points = EACH / (half * 2)
      const middle = [mid.x, mid.y, mid.z]
      // Millimetres as the thing's shapes have them: across and to the front from its middle, up from its foot.
      const nought = [mid.x, one.box.min.y, mid.z]
      for (const [[axis, way], flat] of [[right, true], [high, false]]) {
        const reach = half * way
        const [lo, hi] = [Math.min(-reach, reach), Math.max(-reach, reach)].map(v => v + middle[axis] - nought[axis])
        for (let v = Math.ceil(lo / every); v <= hi / every; v += 1) {
          const at = EACH / 2 + (v * every + nought[axis] - middle[axis]) * way * points * (flat ? 1 : -1)
          g.strokeStyle = v === 0 ? 'rgba(10,63,122,0.55)' : 'rgba(10,63,122,0.2)'
          g.lineWidth = 1
          g.beginPath()
          if (flat) { g.moveTo(x0 + at, y0); g.lineTo(x0 + at, y0 + EACH) } else { g.moveTo(x0, y0 + at); g.lineTo(x0 + EACH, y0 + at) }
          g.stroke()
          if (at > 36 && at < EACH - 36 && (v % 2 === 0 || half * 2 / every <= 8)) { if (flat) say(String(Math.round(v * every * 1000)), x0 + at, y0 + EACH - 12, 'center'); else say(String(Math.round(v * every * 1000)), x0 + 4, y0 + at) }
        }
      }
      say(name + ', mm', x0 + EACH / 2, y0 + 14, 'center')
    })
    const { scene, camera } = one.look(1)
    camera.zoom = 1.15 // its box's corners stay further out than it does
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    g.drawImage(canvas, ...place(3), EACH, EACH)
    say('At an angle', EACH * 1.5, EACH + 14, 'center')
    g.strokeStyle = '#ffffff'
    g.lineWidth = 4
    g.beginPath(); g.moveTo(EACH, 0); g.lineTo(EACH, EACH * 2); g.moveTo(0, EACH); g.lineTo(EACH * 2, EACH); g.stroke()
    return page.toDataURL('image/jpeg', 0.88)
  } finally { one.dispose(); mats.dispose(); target.dispose(); screen.dispose(); lit.dispose(); renderer.dispose(); renderer.forceContextLoss() }
}

/** A canvas showing one thing: show(item) once its files came, turn(by, up), picture(w, h) as an address to keep. */
export function makePortrait(canvas, brand = null) {
  const renderer = renderer3d(canvas, true)
  const mats = makeMaterials(renderer, brand)
  const target = reflected(renderer)
  const screen = litScreen()
  const lit = new THREE.MeshBasicMaterial({ map: screen })
  let [now, turn, tilt, gone, item, hangs] = [null, 0.62, 0.3, false, null, false]
  function draw() {
    if (!now) return
    const [w, h] = [canvas.clientWidth || 300, canvas.clientHeight || 300]
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(w, h, false)
    const { scene, camera } = now.look(w / h, turn, tilt, now.round / Math.min(1, w / h) * (item.kind === NEON_KIND ? 0.62 : 1)) // its glow reaches further than it does
    renderer.render(scene, camera)
  }
  function build() {
    now?.dispose()
    now = sitting({ format: 2, level: 'g', high: 6, view: [0, 0, 1000, 1000], accent: 0x9a3222, rooms: [], walls: [], items: [item] }, mats, target.texture, lit, { hangs })
    if (item.kind === NEON_KIND) now.scene.background = new THREE.Color(0x2b2521) // light shows against something dark
    draw()
    const missing = mats.wanted()
    if (missing.length) { const mine = item; fetchModels(missing).then(came => { if (!gone && came.length && item === mine) build() }) }
  }
  return {
    show(next, on) { if (next.kind === NEON_KIND && item?.kind !== NEON_KIND) [turn, tilt] = [0.3, 0.08]; item = next; hangs = on === 'wall' || on === 'ceiling'; build() },
    turn(by, up) { turn += by; tilt = Math.max(-0.5, Math.min(1.45, tilt + up)); draw() },
    /** Seen from the usual side again. */
    home() { [turn, tilt] = [0.62, 0.3]; draw() },
    draw,
    /** A small one from the usual side, whichever way it is turned here. */
    picture(w, h, type = 'image/webp', how = 0.82) {
      renderer.setPixelRatio(2)
      renderer.setSize(w, h, false)
      const { scene, camera } = now.look(w / h)
      if (item.kind === NEON_KIND) { camera.zoom = 1.55; camera.updateProjectionMatrix() }
      renderer.render(scene, camera)
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
      const g = c.getContext('2d')
      g.imageSmoothingQuality = 'high'
      g.drawImage(canvas, 0, 0, w, h)
      draw()
      return c.toDataURL(type, how)
    },
    dispose() { gone = true; now?.dispose(); mats.dispose(); target.dispose(); screen.dispose(); lit.dispose(); renderer.dispose(); renderer.forceContextLoss() },
  }
}
