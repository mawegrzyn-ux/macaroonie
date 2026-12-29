// Each thing of the store designer's list as a picture, drawn by the live
// restaurant's own code (pictures.mjs opens this in a browser).

import * as THREE from 'three'
import { addThing, emptyRoom, find } from '@shared/scene/edit.js'
import { onLevel } from '@shared/scene/floor.js'
import { addLevel } from '@shared/scene/levelEdit.js'
import { GROUPS } from '@shared/scene/things.js'
import { isWay } from '@shared/scene/ways.js'
import { makeMaterials } from '../../three/materials.js'
import { fetchModels } from '../../three/models.js'
import { buildRoom } from '../../three/room.js'
import { litScreen, reflected } from '../../three/world.js'

const [WIDE, HIGH] = [264, 208]
const things = GROUPS.flatMap(g => g.things)

window.shoot = async columns => {
  const canvas = document.createElement('canvas')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
  Object.assign(renderer, { toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.15 })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.setPixelRatio(2) // twice as large and then half, so that thin things aren't ragged
  renderer.setSize(WIDE, HIGH, false)
  // A made up logo and picture, so that the list shows what they are for.
  const drawn = (w, h, how) => { const c = document.createElement('canvas'); Object.assign(c, { width: w, height: h }); how(c.getContext('2d')); return c.toDataURL('image/png') }
  const logo = drawn(720, 300, g => { g.fillStyle = '#7a1f2b'; g.beginPath(); g.arc(150, 150, 112, 0, 7); g.fill(); g.fillStyle = '#efeae1'; g.beginPath(); g.moveTo(98, 118); g.lineTo(202, 118); g.lineTo(178, 206); g.lineTo(122, 206); g.fill(); g.fillStyle = '#7a1f2b'; g.font = 'bold 104px sans-serif'; g.fillText('Your logo'.slice(0, 4), 296, 142); g.fillText('logo', 296, 244) })
  const photo = drawn(640, 480, g => { const sky = g.createLinearGradient(0, 0, 0, 480); sky.addColorStop(0, '#f2b36b'); sky.addColorStop(1, '#f7dfb8'); g.fillStyle = sky; g.fillRect(0, 0, 640, 480); g.fillStyle = '#fff4d8'; g.beginPath(); g.arc(450, 150, 54, 0, 7); g.fill(); g.fillStyle = '#4d6b58'; g.beginPath(); g.moveTo(0, 480); g.lineTo(0, 330); g.lineTo(190, 190); g.lineTo(380, 370); g.lineTo(500, 280); g.lineTo(640, 390); g.lineTo(640, 480); g.fill() })
  const mats = makeMaterials(renderer, { logo })
  const around = reflected(renderer).texture
  const lit = new THREE.MeshBasicMaterial({ map: litScreen() })
  const sheet = document.createElement('canvas')
  Object.assign(sheet, { width: columns * WIDE, height: Math.ceil(things.length / columns) * HIGH })
  const g = sheet.getContext('2d')
  g.imageSmoothingQuality = 'high'

  let plan = emptyRoom({ wide: 24000, deep: 24000 })
  plan = { ...plan, accent: 0x7a1f2b }
  const two = addLevel(plan, 'over')
  const above = two.plan ?? two
  await fetchModels(['picture:' + logo, 'picture:' + photo])
  await fetchModels(things.flatMap(t => (t.file || t.kind === 'globeLamp' ? [t.kind] : [])))
  for (const [i, thing] of things.entries()) {
    const { plan: next, id } = addThing(isWay(thing) || thing.kind === 'void' ? above : plan, thing, [12000, 12000])
    // Standing by itself, facing the camera, whatever wall it went to; a lamp as if the room were low.
    const item = { ...find(next, id), ...(thing.kind === 'picture' ? { options: { image: photo } } : {}), ...(isWay(thing) ? {} : { faces: 'south' }), ...(thing.on === 'ceiling' && !thing.flush ? { z: [1900, 2600] } : {}) }
    const level = onLevel({ ...next, items: [item] }, item.level)
    const room = buildRoom({ ...level, rooms: [], walls: [] }, mats)
    for (const s of room.slots) s.face.material = lit
    for (const f of [...room.devices.values()].flat()) f.material = lit
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(thing.on === 'ceiling' || /[lL]amp|festoon|neon|lightStrip|stripCurtain/.test(thing.kind) ? 0x9c9184 : 0xe9e2d6)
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
    const hangs = thing.on === 'wall' || thing.on === 'ceiling'
    scene.add(sun, sun.target, ...(hangs ? [] : [floor]))
    const [turn, tilt] = hangs ? [0.42, 0.16] : [0.62, 0.42]
    const camera = new THREE.PerspectiveCamera(22, WIDE / HIGH, 0.01, 400)
    const way = new THREE.Vector3(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt))
    // As near as all its corners allow.
    let far = r
    for (let k = 0; k < 60; k += 1) {
      camera.position.copy(mid).addScaledVector(way, far)
      camera.lookAt(mid)
      camera.updateMatrixWorld()
      const out = [0, 1, 2, 3, 4, 5, 6, 7].some(c => { const p = new THREE.Vector3(c & 1 ? box.min.x : box.max.x, c & 2 ? box.min.y : box.max.y, c & 4 ? box.min.z : box.max.z).project(camera); return Math.abs(p.x) > 0.9 || Math.abs(p.y) > 0.88 || p.z > 1 })
      if (!out) break
      far *= 1.06
    }
    renderer.render(scene, camera)
    g.drawImage(canvas, (i % columns) * WIDE, Math.floor(i / columns) * HIGH, WIDE, HIGH)
    room.dispose()
  }
  return { url: sheet.toDataURL('image/png'), keys: things.map(t => t.key), wide: WIDE, high: HIGH, columns }
}
window.ready = true
