// One thing by itself in good light, as the live restaurant draws it: the
// pictures of the store designer's list (things/make/studio.js) and what Pepper
// built from a photo, to turn and look at before it is kept.

import * as THREE from 'three'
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
    const { scene, camera } = now.look(w / h, turn, tilt, now.round / Math.min(1, w / h))
    renderer.render(scene, camera)
  }
  function build() {
    now?.dispose()
    now = sitting({ format: 2, level: 'g', high: 6, view: [0, 0, 1000, 1000], accent: 0x9a3222, rooms: [], walls: [], items: [item] }, mats, target.texture, lit, { hangs })
    draw()
    const missing = mats.wanted()
    if (missing.length) { const mine = item; fetchModels(missing).then(came => { if (!gone && came.length && item === mine) build() }) }
  }
  return {
    show(next, on) { item = next; hangs = on === 'wall' || on === 'ceiling'; build() },
    turn(by, up) { turn += by; tilt = Math.max(-0.5, Math.min(1.45, tilt + up)); draw() },
    /** Seen from the usual side again. */
    home() { [turn, tilt] = [0.62, 0.3]; draw() },
    draw,
    /** A small one from the usual side, whichever way it is turned here. */
    picture(w, h, type = 'image/webp', how = 0.82) {
      renderer.setPixelRatio(2)
      renderer.setSize(w, h, false)
      const { scene, camera } = now.look(w / h)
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
