// The live restaurant's 3D picture on a canvas (docs/RESTAURANT_SCENE.md, How it
// is drawn): the camera, the light, the people, and finding what was tapped. No
// React here: Stage.jsx owns one of these and tells it what to show.
//
// A real screen isn't drawn: its face is a hole in the picture, where nothing
// is painted at all, and the page laid out behind the canvas shows through it.
// Whatever stands in front of the screen is painted over the hole as usual.

import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { fitView, screenMatrix } from '@shared/scene/frame.js'
import { BACK, makeMaterials } from './materials.js'
import { buildRoom } from './room.js'
import { makePerson } from './person.js'

const FOV = 30
const TILT = 34 * Math.PI / 180 // how far down the camera looks
const START = -Math.PI / 4 // from the plan's bottom left corner
const CLOSEST = 6
const LOOK = 2.1 // how much closer a named place is seen, at the least
const LOOK_FROM = 11 // and from no further than this, in metres, on a big floor
const MAX_LIGHTS = 3 // beside the sun: each one costs on every spot of the picture
// What is left out, step by step, on a device that can't keep up.
const LEVELS = [{ sharp: 2, shadow: 2048 }, { sharp: 1, shadow: 1024 }, { sharp: 1, shadow: 0 }]
const SLOW_MS = 70

const ease = (now, want, dt, speed = 7) => { const next = now + (want - now) * (1 - Math.exp(-speed * dt)); return Math.abs(want - next) < 1e-3 ? want : next }

/** Throws when this browser can't draw 3D. */
export function makeWorld(canvas, first) {
  let plan = first
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const mats = makeMaterials(renderer)
  let room = buildRoom(plan, mats)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(BACK)
  scene.add(room.group)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const surroundings = pmrem.fromScene(new RoomEnvironment(), 0.04)
  pmrem.dispose()
  scene.environment = surroundings.texture
  scene.environmentIntensity = 0.42
  scene.add(new THREE.HemisphereLight(0x93a6cc, 0x4a3020, 0.42))
  let mid
  const sun = new THREE.DirectionalLight(0xffd29a, 2.4)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.025
  sun.castShadow = true
  scene.add(sun, sun.target)
  const lamps = new THREE.Group()
  scene.add(lamps)
  /** The sun over this floor, and the strongest lamps in it. */
  function light() {
    const [x1, y1, x2, y2] = room.box
    mid = [(x1 + x2) / 2, (y1 + y2) / 2, 0.6]
    const wide = Math.hypot(x2 - x1, y2 - y1) / 2 + 0.5
    sun.position.set(mid[0] - wide * 0.75, wide * 2 + 4, mid[1] + wide * 0.8)
    sun.target.position.set(mid[0], 0, mid[1])
    Object.assign(sun.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide, near: 1, far: wide * 4 + 12 })
    sun.shadow.camera.updateProjectionMatrix()
    lamps.clear()
    for (const l of [...room.lights].sort((a, b) => b.power - a.power).slice(0, MAX_LIGHTS)) {
      const lamp = new THREE.PointLight(l.colour, l.power, l.reach)
      lamp.position.copy(l.at)
      lamps.add(lamp)
    }
  }
  light()

  // A hole, a dark screen, and a till or kiosk that is on.
  const hole = new THREE.MeshBasicMaterial({ color: 0, opacity: 0, blending: THREE.NoBlending })
  const off = new THREE.MeshStandardMaterial({ color: 0x101117, roughness: 0.2 })
  const lit = new THREE.MeshBasicMaterial({ map: litScreen() })
  const dark = () => {
    for (const s of room.slots) s.face.material = off
    for (const face of [...room.devices.values()].flat()) face.material = off
  }
  dark()

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 200)
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })
  const people = new Map()
  const view = { turn: START, near: 1, look: 0, at: mid }
  const want = { turn: START, near: 1, look: 0, at: mid }
  const combined = new THREE.Matrix4()
  const ray = new THREE.Raycaster()
  let [W, H] = [1, 1]
  let level = 0
  let late = 0

  function apply() {
    const { sharp, shadow } = LEVELS[level]
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, sharp))
    renderer.setSize(W, H, false)
    sun.castShadow = shadow > 0
    if (shadow && sun.shadow.mapSize.x !== shadow) {
      sun.shadow.mapSize.set(shadow, shadow)
      sun.shadow.map?.dispose()
      sun.shadow.map = null
    }
  }

  function aim() {
    const { turn } = view
    // Where the camera looks, and its right and up, as the plan's x, y, z.
    const back = [Math.sin(turn) * Math.cos(TILT), Math.cos(turn) * Math.cos(TILT), Math.sin(TILT)]
    const forward = back.map(v => -v)
    const right = [Math.cos(turn), -Math.sin(turn), 0]
    const up = [-Math.sin(turn) * Math.sin(TILT), -Math.cos(turn) * Math.sin(TILT), Math.cos(TILT)]
    const tan = Math.tan(FOV / 2 * Math.PI / 180)
    const fit = fitView(room.corners, mid, { right, up, forward }, [tan * W / H * 0.97, tan * 0.97])
    const dist = fit.dist / (view.near * (1 + (Math.max(LOOK, fit.dist / LOOK_FROM) - 1) * view.look))
    const about = mid.map((v, i) => (v + right[i] * fit.side + up[i] * fit.rise) * (1 - view.look) + view.at[i] * view.look)
    const eye = about.map((v, i) => v + back[i] * dist)
    camera.aspect = W / H
    camera.position.set(eye[0], eye[2], eye[1])
    camera.up.set(0, 1, 0)
    camera.lookAt(about[0], about[2], about[1])
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    combined.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const faces = (n, at) => n[0] * (eye[0] - at[0]) + n[1] * (eye[1] - at[1]) + (n[2] ? n[2] * (eye[2] - at[2]) : 0) > 0
    for (const w of room.walls) w.group.visible = faces(w.n, w.mid)
    for (const s of room.slots) s.seen = faces(s.n, s.o)
  }

  const onScreen = v => [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]
  const world = {
    view, want, get slots() { return room.slots },
    /** This device couldn't keep up. */
    get slow() { return level > 0 },
    /** Another plan in the same picture, seen from where it was (the store designer). */
    setPlan(next) {
      plan = next
      scene.remove(room.group)
      room.dispose()
      room = buildRoom(plan, mats)
      scene.add(room.group)
      light()
      dark()
      aim()
    },
    resize(w, h) { [W, H] = [Math.max(1, w), Math.max(1, h)]; apply(); aim() },
    /** Which places show a real page, and which tills and kiosks are on. */
    show(live, on) {
      for (const s of room.slots) s.face.material = live.has(s.key) ? hole : on.has(s.key) ? lit : off
      for (const [id, faces] of room.devices) for (const face of faces) face.material = on.has(id) || live.has(id) ? lit : off
    },
    turnBy(angle) { want.turn += angle },
    closer(times) { want.near = Math.max(1, Math.min(CLOSEST, want.near * times)) },
    /** A named place on the plan (millimetres), or null for the whole floor. */
    lookAt(at) {
      if (at) want.at = [at[0] / 1000, at[1] / 1000, 0.9]
      if (at && !view.look) view.at = want.at
      want.look = at ? 1 : 0
      want.near = 1
    },
    /** Moves the camera towards where it should be; true while it is on its way. */
    move(dt) {
      const before = JSON.stringify([view.turn, view.near, view.look, view.at])
      view.turn = ease(view.turn, want.turn, dt, 10)
      view.near = ease(view.near, want.near, dt)
      view.look = ease(view.look, want.look, dt)
      view.at = view.at.map((v, i) => ease(v, want.at[i], dt))
      const moved = before !== JSON.stringify([view.turn, view.near, view.look, view.at])
      if (moved) aim()
      return moved
    },
    cast(list, clock, dt) {
      const here = new Set()
      for (const p of list) {
        here.add(p)
        let figure = people.get(p)
        if (!figure) {
          figure = makePerson(p, cloth)
          people.set(p, figure)
          scene.add(figure.group)
          figure.pose(p, clock, 0)
        }
        figure.pose(p, clock, dt)
      }
      for (const [p, figure] of people) if (!here.has(p)) { scene.remove(figure.group); figure.dispose(); people.delete(p) }
    },
    /** Draws it. `gap` is how long since the last one while it runs without a stop: a device that can't keep up gets less. */
    draw(gap) {
      renderer.render(scene, camera)
      if (!gap) return
      late = Math.max(0, late + (gap > SLOW_MS ? 1 : -0.5))
      if (late > 20 && level < LEVELS.length - 1) { level += 1; late = 0; apply() }
    },
    matrixFor: (slot, w, h) => screenMatrix(combined.elements, slot, w, h, W, H),
    /** How many pixels of the picture run along a slot's top edge. */
    lengthOf(slot) {
      const [a, b] = [world.project(slot.o), world.project(slot.o.map((v, i) => v + slot.u[i]))]
      return Math.hypot(a[0] - b[0], a[1] - b[1])
    },
    distanceTo: slot => camera.position.distanceTo(new THREE.Vector3(slot.o[0], slot.o[2], slot.o[1])),
    /** A place over the floor ([x, y, z] in metres) in the picture. */
    project: ([x, y, z]) => onScreen(new THREE.Vector3(x, z, y).project(camera)),
    /** The thing at a spot of the picture: { item, screen } or null. */
    pick(x, y) {
      ray.setFromCamera(new THREE.Vector2(x / W * 2 - 1, 1 - y / H * 2), camera)
      return ray.intersectObjects(room.picks.filter(({ userData: { wall } }) => !wall || (wall.group.visible && !wall.between)), false)[0]?.object.userData || null
    },
    dispose() {
      for (const f of people.values()) f.dispose()
      room.dispose()
      mats.dispose()
      surroundings.dispose()
      for (const m of [hole, off, lit, cloth]) m.dispose()
      lit.map.dispose()
      sun.shadow.map?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
  return world
}

/** What a till or kiosk that is on shows: buttons with no words, as its own screen isn't shown here. */
function litScreen() {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = '#e8e2d6'
  g.fillRect(0, 0, 128, 128)
  g.fillStyle = '#2f7f76'
  g.fillRect(0, 0, 128, 22)
  const colours = ['#d9a25a', '#c8794a', '#8fae6a', '#6f9bb5']
  for (let i = 0; i < 9; i += 1) { g.fillStyle = colours[(i * 3) % 4]; g.fillRect(8 + (i % 3) * 39, 30 + Math.floor(i / 3) * 32, 34, 26) }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
