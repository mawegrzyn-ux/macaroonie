// The live restaurant's 3D picture on a canvas (docs/RESTAURANT_SCENE.md, How it
// is drawn): the camera, the light, the people, and finding what was tapped. No
// React here: Stage.jsx owns one of these and tells it what to show.
//
// A real screen isn't drawn: its face is a hole in the picture, where nothing
// is painted at all, and the page laid out behind the canvas shows through it.
// Whatever stands in front of the screen is painted over the hole as usual.

import * as THREE from 'three'
import { makeCamera } from '@shared/scene/camera.js'
import { tapping } from '@shared/scene/chores.js'
import { screenMatrix, sideSeen } from '@shared/scene/frame.js'
import { groundOf } from '@shared/scene/levels.js'
import { inside } from '@shared/scene/shape.js'
import { BACK, makeMaterials } from './materials.js'
import { makeHouse } from './house.js'
import { fetchModels } from './models.js'
import { folk } from '../people/folk.js'
import { makePerson } from './person.js'
import { SOLID, makeLens } from './lens.js'
import { makeLight } from './light.js'
import { GLOW, makeShine } from './shine.js'
import { makeStation, makeTray } from './station.js'

const MAX_LIGHTS = 3 // beside the sun: each one costs on every spot of the picture
// What is left out, step by step, on a device that can't keep up.
const LEVELS = [
  { sharp: 2, shadow: 2048, shade: true, air: true, shine: true },
  { sharp: 2, shadow: 2048, shade: true, air: true },
  { sharp: 1, shadow: 1024, shade: true, air: true },
  { sharp: 1, shadow: 1024, shade: false, air: true },
  { sharp: 1, shadow: 0, shade: false, air: false },
]
const SLOW_MS = 60
const [FLAT, STEEP] = [0.38, 0.54] // how steeply it is looked down on where the floor stops being a mirror: it would hardly show, and costs a second picture

const NEAREST = 0.12 // metres from the camera: nothing closer is drawn
const BEHIND = 0.15 // metres behind a wall's face a thing on it may lie and still be found

/** Throws when this browser can't draw 3D. `brand`: the group's colours by name, for floors and walls made in them. */
export function makeWorld(canvas, first, brand = null) {
  let allWalls = false
  let plan = first
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false // only when something that throws one moved: moved()
  const mats = makeMaterials(renderer, brand)
  const house = makeHouse(plan, mats)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(BACK)
  scene.add(house.group)
  const bounced = makeLight(renderer, house, () => world.onCrowd?.())
  let version = 0 // another each time the room is built again
  let lifting = false

  const surroundings = reflected(renderer)
  scene.environment = surroundings.texture
  scene.environmentIntensity = 0.5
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
    const { box: [x1, y1, x2, y2], corners, base } = house.frame
    mid = [(x1 + x2) / 2, (y1 + y2) / 2, 0.6]
    const ups = corners.map(c => c[2])
    const wide = Math.hypot(x2 - x1, y2 - y1, Math.max(...ups) - Math.min(...ups) - 3) / 2 + 0.5
    sun.position.set(mid[0] - wide * 0.75, base + wide * 2 + 4, mid[1] + wide * 0.8)
    sun.target.position.set(mid[0], base, mid[1])
    Object.assign(sun.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide, near: 1, far: wide * 4 + 12 })
    sun.shadow.camera.updateProjectionMatrix()
    lamps.clear()
    for (const l of [...house.shown.flatMap(f => f.room.lights.map(o => ({ ...o, up: f.y }))), ...(house.loose?.room.lights || []).map(o => ({ ...o, up: 0, at: o.at.clone().applyMatrix4(house.loose.room.group.matrix) }))].sort((a, b) => b.power - a.power).slice(0, MAX_LIGHTS)) {
      const lamp = new THREE.PointLight(l.colour, l.power, l.reach)
      lamp.position.copy(l.at)
      lamp.position.y += l.up
      lamps.add(lamp)
    }
  }
  light()

  // A hole, a dark screen, and a till or kiosk that is on.
  const hole = new THREE.MeshBasicMaterial({ color: 0, opacity: 0, blending: THREE.NoBlending })
  const off = new THREE.MeshStandardMaterial({ color: 0x101117, roughness: 0.2 })
  const lit = new THREE.MeshBasicMaterial({ map: litScreen() })
  /** Every room there is, the thing drawn apart with them. */
  const rooms = () => [...house.floors.map(f => f.room), ...(house.loose ? [house.loose.room] : [])]
  const slots = () => rooms().flatMap(r => r.slots)
  const dark = () => {
    for (const s of slots()) s.face.material = off
    for (const room of rooms()) for (const face of [...room.devices.values()].flat()) face.material = off
  }
  dark()

  const camera = new THREE.PerspectiveCamera(30, 1, NEAREST, 600) // a 40 m floor in a narrow picture is seen from over 200 m
  const lens = makeLens(renderer, scene, camera)
  const shine = makeShine(renderer, scene, camera, lens, bounced.uniforms)
  /** What is in the scene and not of the room. */
  const extras = () => [...lens.own, shine.over, ...rooms().map(r => r.air.group)]
  /** How high the floor looked at is. */
  const floorUp = () => (cam.inside ? house.yOf(here) : house.shown[0].y)
  /** How much of a mirror the floor is from here. */
  const mirrored = () => (cam.inside ? 1 : house.shown.length > 1 ? 0 : 1 - THREE.MathUtils.smoothstep(cam.view.tilt, FLAT, STEEP))
  /** What the light depends on: the floors shown and how high they are, the plan, and which screens are on. */
  const lightKey = () => [house.shown.map(f => f.id + f.y.toFixed(2)), version, [...new Set([...screens[0], ...screens[1]])].sort()].join('|')
  /** A picture where a real page shows, for what is mirrored and what glows. */
  const pages = on => { for (const s of slots()) if (screens[0].has(s.key)) s.face.material = on ? lit : hole }
  // Who is there is drawn once their shapes have come (people/folk.js): the room doesn't wait for them, and a room nobody is in never asks.
  let crowd = null
  let asked = false
  let gone = false
  function callCrowd() {
    asked = true
    folk().then(all => {
      if (gone) return all.pictures.dispose()
      crowd = { all, finish: { cloth: mats.folk(all.pictures), shadow: mats.folkShadow(), held: mats.held() } }
      world.onCrowd?.()
    }, e => console.warn(e.message))
  }
  /** Fetches the things from files this plan has and that aren't here: boxes stand in for them until then. */
  function callThings() {
    const names = mats.wanted()
    if (names.length) fetchModels(names).then(came => {
      if (gone || !came.length) return
      house.came(came)
      version += 1
      for (const room of rooms()) room.air.group.visible = LEVELS[level].air
      light()
      dark()
      stale = 2
      aim()
      world.show(...screens)
      world.onCrowd?.()
    })
  }
  // What the cooks work with (station.js): a place by its thing's id, and what each of them carries.
  const benches = new Map()
  let ticks = 0
  const trays = new Map()
  const joins = o => { bounced.takeAll(o); o.traverse(m => m.layers.enable(SOLID)); scene.add(o) }
  /** Every tool where it is now. Gives what the cooks' hands are on: a Map by cook. */
  function handle(list, places) {
    const out = new Map()
    const at = new Map(list.filter(p => p.task).map(p => [p.task.at, p]))
    const all = new Set(places)
    for (const [s, b] of benches) if (!all.has(s)) { scene.remove(b.group); b.dispose(); benches.delete(s) }
    for (const s of places) {
      if (!benches.has(s)) benches.set(s, makeStation(s, crowd.finish.held))
      const b = benches.get(s)
      const floor = house.floorAt(s.at)
      b.group.visible = floor != null
      b.group.position.y = floor ?? 0
      if (b.take(house.inHand(s.id, s.at[2]))) joins(b.group)
      const p = at.get(s)
      const works = p && !['lift', 'down'].includes(p.task.work)
      const now = b.set(works ? p.task : null, works ? p.task.secs - Math.max(0, p.pause) : 0)
      if (now) out.set(p, now)
    }
    for (const [p, t] of trays) if (!list.includes(p)) { scene.remove(t.mesh); t.dispose(); trays.delete(p) }
    for (const p of list) {
      const moves = p.task && ['lift', 'down'].includes(p.task.work) ? p.task : null
      const on = moves?.at || p.tray
      if (!places.length || !(on || p.carry)) continue
      if (!trays.has(p)) { const t = makeTray(crowd.finish.held); trays.set(p, t); joins(t.mesh) }
      const t = trays.get(p)
      const feet = house.feetOf(p)
      t.mesh.visible = on ? benches.get(on).group.visible : feet != null
      const body = new THREE.Matrix4().makeRotationY(people.get(p)?.group.rotation.y ?? 0).setPosition(p.pos[0], feet ?? 0, p.pos[1])
      if (on) benches.get(on).group.updateWorldMatrix(true, false)
      const hands = t.set(body, p.tall, on && benches.get(on).group.matrixWorld, on, moves, moves ? moves.secs - Math.max(0, p.pause) : 0)
      if (hands) out.set(p, { ...hands, lean: moves ? 0.1 : -0.02, head: [moves ? 0.35 : 0.08, 0], turn: 0 })
    }
    return out
  }
  /** What someone's hands are on: tools, the screen before them, or the bag that waits for them. */
  function on(p, held) {
    if (held) return held
    const has = {}
    if (p.bagAt) { const { at: [x, y], up } = p.bagAt; const floor = house.floorAt([x, y, plan.spots?.collect?.[2]]); if (floor != null) has.bagAt = new THREE.Vector3(x, floor + up, y) }
    const touches = p.screen && ['till', 'tap', 'pay'].includes(p.doing) && !p.path.length && house.screen(p.screen)
    if (touches) {
      // A guest pays on the card machine under the screen.
      const pays = p.doing === 'pay'
      const { a, b, off } = pays ? { a: 0.83, b: 1 + 0.13 / touches.tall, off: 0.1 } : tapping(ticks + (p.beat || 0), p.doing === 'till' ? 0.75 : 0.8, p.figure)
      const [x, y, z] = [0, 1, 2].map(i => touches.o[i] + touches.u[i] * a + touches.v[i] * b + touches.n[i] * off)
      if (!pays || (p.long - p.pause > 0.35 && p.long - p.pause < 0.9)) has.R = { at: new THREE.Vector3(x, z + touches.y, y), holds: pays ? 'reader' : 'screen', palm: pays ? 0.3 : 1, tip: true }
    }
    return has
  }
  let screens = [new Set(), new Set()] // which are live and which on, as last told
  const people = new Map()
  const cam = makeCamera(house.frame, house.door(house.show))
  let here = house.show // the level someone walking inside is on
  const combined = new THREE.Matrix4()
  const ray = new THREE.Raycaster()
  const spots = new THREE.Vector2()
  let [W, H] = [1, 1]
  let level = 0
  let late = 0
  let wanted = house.show // the level picked to see
  let stale = 2 // the shadows: 2 now, 1 with the next picture

  function apply() {
    const { sharp, shadow, shade, air, shine: shines = false } = LEVELS[level]
    const ratio = Math.min(window.devicePixelRatio || 1, sharp)
    renderer.setPixelRatio(ratio)
    renderer.setSize(W, H, false)
    lens.fit(W, H, ratio, shade)
    shine.fit(W, H, ratio, shines)
    for (const room of rooms()) room.air.group.visible = air
    stale = 2
    sun.castShadow = shadow > 0
    if (shadow && sun.shadow.mapSize.x !== shadow) {
      sun.shadow.mapSize.set(shadow, shadow)
      sun.shadow.map?.dispose()
      sun.shadow.map = null
    }
  }

  function aim() {
    cam.shape(W / H)
    const { eye, axes: { forward, up }, tan } = cam.pose
    camera.aspect = W / H
    camera.fov = Math.atan(tan) * 360 / Math.PI
    camera.position.set(eye[0], eye[2], eye[1])
    camera.up.set(up[0], up[2], up[1])
    camera.lookAt(eye[0] + forward[0], eye[2] + forward[2], eye[1] + forward[1])
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    combined.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const faces = (n, at) => n[0] * (eye[0] - at[0]) + n[1] * (eye[1] - at[1]) + (n[2] ? n[2] * (eye[2] - at[2]) : 0) > 0
    for (const w of house.walls) {
      w.near = w.clear && !allWalls && !faces(w.n, w.mid) // looked through from outside: it takes no taps
      const seen = allWalls || w.inner || w.clear || faces(w.n, w.mid)
      if (w.group.visible !== seen) { w.group.visible = seen; stale = 2 }
    }
    // A screen partly behind the camera can't be laid as a page: it is dark until all of it is ahead.
    const ahead = p => p.reduce((d, v, i) => d + (v - eye[i]) * forward[i], 0) > NEAREST
    const shown = new Set(house.shown.map(f => f.id))
    for (const s of house.slots) s.seen = shown.has(s.level) && faces(s.n, s.o) && [s.o, s.o.map((v, i) => v + s.u[i]), s.o.map((v, i) => v + s.v[i]), s.o.map((v, i) => v + s.u[i] + s.v[i])].every(ahead)
  }

  /** Another level seen, or all of them, or from inside: the camera, the light and the screens follow. */
  function seeAs(level) {
    if (!house.look(level, cam.inside)) return
    cam.setRoom(house.frame, cam.inside ? null : house.door(house.show === 'all' ? groundOf(plan) : house.show))
    light()
    stale = 2
    aim()
  }

  const aimRay = (x, y) => ray.setFromCamera(new THREE.Vector2(x / W * 2 - 1, 1 - y / H * 2), camera)
  /** How far off the first wall is that hides what is behind it, where the ray looks. */
  function walled() {
    const hits = ray.intersectObjects(house.walls.filter(w => w.group.visible).map(w => w.group), true)
    return hits.find(h => !h.object.material.userData.glass && h.object.visible && h.object.parent.visible)?.distance ?? Infinity
  }
  function found(x, y) {
    aimRay(x, y)
    const apart = house.loose?.room.group.visible ? house.loose.room.picks : []
    const hit = ray.intersectObjects([...house.shown.flatMap(f => f.room.picks), ...apart].filter(({ userData: { wall } }) => !wall || (wall.group.visible && wall.whole)), false)[0]
    return hit && allWalls && walled() < hit.distance - BEHIND ? undefined : hit
  }
  const onScreen = v => [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H]
  const world = {
    cam, get slots() { return house.slots },
    /** Told when there is more to draw: the people, or things from files. */
    onCrowd: null,
    /** Told when someone inside has come to another level. */
    onLevel: null,
    /** The light that bounces is there and as the room is (light.js). */
    get lit() { return bounced.done },
    /** This device couldn't keep up. */
    get slow() { return level > 1 },
    /** Another plan in the same picture, seen from where it was (the store designer). `apart`: the ids of what to draw on its own, so that moving it is quick (house.js). */
    setPlan(next, apart = []) {
      plan = next
      house.setPlan(plan, apart)
      version += 1
      callThings()
      cam.setRoom(house.frame, house.door(house.show === 'all' ? groundOf(plan) : house.show))
      for (const room of rooms()) room.air.group.visible = LEVELS[level].air
      light()
      dark()
      stale = 2
      aim()
    },
    resize(w, h) { [W, H] = [Math.max(1, w), Math.max(1, h)]; apply(); aim() },
    /** Which places show a real page, and which tills and kiosks are on. */
    show(live, on) {
      screens = [live, on]
      for (const s of slots()) s.face.material = live.has(s.key) ? hole : on.has(s.key) ? lit : off
      for (const room of rooms()) {
        for (const [id, faces] of room.devices) for (const face of faces) face.material = on.has(id) || live.has(id) ? lit : off
        room.air.show(new Set([...live, ...on]))
      }
    },
    /** The level seen: an id, or 'all' for all of them lifted apart. Someone inside goes to it. */
    setLevel(want) {
      if (cam.inside && want !== 'all') { const { at, up } = house.door(want); cam.rise(up, house.ground, at); here = wanted = want; return }
      wanted = want
      seeAs(want)
    },
    /** The level someone inside is on; null from above. */
    get inside() { return cam.inside ? here : null },
    turnBy: cam.turnBy,
    closer: cam.closer,
    /** A named place on the plan (millimetres), or null for the whole floor. */
    lookAt: at => cam.lookAt(at && at.map(v => v / 1000)),
    /** How the lifts and escalators are now (rides.js). */
    ways(states) { if (house.ways(states)) stale += 1 },
    /** Moves the camera towards where it should be; true while it is on its way. */
    move(dt) {
      const moved = cam.move(dt)
      const lifted = lifting = house.move(dt)
      const dawns = bounced.move(dt)
      if (moved && cam.inside) {
        const now = house.levelAt(cam.feet)
        // Out again they see the level they were on.
        if (now !== here) { here = now; if (wanted !== 'all') wanted = now; world.onLevel?.(now) }
      }
      seeAs(wanted)
      if (lifted) stale = 2
      if (moved || lifted) aim()
      return moved || lifted || dawns
    },
    /** The people as they are at `clock`, `dt` seconds on; `places`: where the cooks among them work (makeCast(), `stations`). */
    cast(list, clock, dt, places = []) {
      ticks = clock
      if (!crowd) { if (list.length && !asked) callCrowd(); return }
      const held = handle(list, places)
      const here = new Set()
      for (const p of list) {
        here.add(p)
        let figure = people.get(p)
        const fresh = !figure
        if (fresh) {
          figure = makePerson(p, crowd.all, crowd.finish)
          people.set(p, figure)
          bounced.takeAll(figure.group)
          figure.group.traverse(m => m.layers.enable(SOLID))
          scene.add(figure.group, figure.bag)
        }
        const feet = house.feetOf(p)
        figure.group.position.y = feet ?? 0
        const has = on(p, held.get(p))
        if (fresh) figure.pose(p, clock, 0, has)
        figure.pose(p, clock, dt, has)
        if (feet == null) { figure.group.visible = false; figure.bag.visible &&= !p.bag }
      }
      for (const [p, figure] of people) if (!here.has(p)) { scene.remove(figure.group, figure.bag); figure.dispose(); people.delete(p) }
      if (list.length) stale += 1
    },
    /**
     * Draws it as it is at `clock` seconds. `gap` is how long since the last one while it runs without a
     * stop: a device that can't keep up gets less. Shadows of people who walk are drawn every second time.
     */
    draw(gap, clock = 0) {
      if (stale > 1) {
        renderer.shadowMap.needsUpdate = true
        stale = 0
        bounced.takeAll(scene)
        for (const s of slots()) s.face.layers.enable(GLOW)
      }
      if (lifting) bounced.uniforms.bounceOn.value = 0 // the light is that of floors that stay where they are
      else bounced.work(lightKey(), sun, lamps.children)
      if (bounced.unseen) {
        renderer.shadowMap.needsUpdate = true
        bounced.surround(scene, extras(), pages, floorUp(), surroundings.texture)
        renderer.shadowMap.needsUpdate = true // without the walls out of the camera's way
      }
      bounced.dress(scene)
      lens.look()
      shine.look(floorUp(), mirrored(), extras(), pages)
      renderer.getDrawingBufferSize(spots)
      for (const f of house.shown) f.room.air.at(clock, spots, lens)
      house.loose?.room.air.at(clock, spots, lens)
      renderer.render(scene, camera)
      if (!gap) return
      late = Math.max(0, late + (gap > SLOW_MS ? 1 : -0.5))
      if (late > 20 && level < LEVELS.length - 1) { level += 1; late = 0; apply() }
    },
    matrixFor: (slot, w, h) => screenMatrix(combined.elements, slot, w, h, W, H),
    /** How many pixels of the picture run along a slot's top edge. */
    lengthOf(slot) {
      const [a, b] = [world.project(slot.o), world.project(slot.o.map((v, i) => v + slot.u[i]))]
      if (!a || !b) return 1
      return Math.hypot(a[0] - b[0], a[1] - b[1])
    },
    distanceTo: slot => camera.position.distanceTo(new THREE.Vector3(slot.o[0], slot.o[2], slot.o[1])),
    /** A place over the floor ([x, y, z] in metres) in the picture; null behind the camera. */
    project([x, y, z]) {
      const v = new THREE.Vector3(x, z, y).applyMatrix4(camera.matrixWorldInverse)
      return v.z > -NEAREST ? null : onScreen(v.applyMatrix4(camera.projectionMatrix))
    },
    /** How many pixels of the picture a metre is there. */
    pixelsAt([x, y, z]) { const v = new THREE.Vector3(x, z, y).applyMatrix4(camera.matrixWorldInverse); return H / 2 / Math.tan(camera.fov * Math.PI / 360) / Math.max(NEAREST, -v.z) },
    /** A place `high` metres over a person's feet in the picture; null when they can't be seen. */
    over(p, high) { const feet = house.feetOf(p); return feet == null ? null : world.project([p.pos[0], p.pos[1], feet + high]) },
    /** A spot of the picture (pixels) as the camera counts it: each -1 to 1, up being 1. */
    spot: (x, y) => [x / W * 2 - 1, 1 - y / H * 2],
    /** The thing at a spot of the picture: { item, screen } or null. */
    pick(x, y) { return found(x, y)?.object.userData || null },
    /** Every wall shown whole from above too, or those in the way left out and cut low. */
    showWalls(on) { if (allWalls === on) return; allWalls = on; house.allWalls = on; stale = 2; aim() },
    /** Whether a wall stands between here and a spot ([x, y, z] in metres). */
    covered(at) {
      if (!allWalls) return false
      const to = new THREE.Vector3(at[0], at[2], at[1]).sub(camera.position)
      ray.set(camera.position, to.clone().normalize())
      return walled() < to.length() - BEHIND
    },
    /** The screen on the side of a two sided thing that is seen from here, or null (frame.js). */
    sideOf: item => sideSeen(house.slots, item, [camera.position.x, camera.position.z, camera.position.y]),
    // For the store designer, in the plan's metres with z as high as it is in the picture:
    /** The thing at a spot of the picture and where it was touched: { item, at: [x, y, z] } or null. */
    grab(x, y) { const hit = found(x, y); return hit ? { item: hit.object.userData.item, at: [hit.point.x, hit.point.z, hit.point.y] } : null },
    /** Where the wall seen at a spot of the picture is, and the way it looks: { id, inner, at, n, far } or null. */
    wallAt(x, y) {
      aimRay(x, y)
      let best = null
      for (const w of house.walls) if (w.group.visible && !w.near && !w.piece) { const hit = ray.intersectObject(w.group, true)[0]; if (hit && (!best || hit.distance < best.far)) best = { id: w.id, inner: w.inner, far: hit.distance, at: [hit.point.x, hit.point.z, hit.point.y], n: w.n } }
      return best
    },
    /** The spot at height z seen at a spot of the picture: [x, y], or null in the sky. */
    planeAt: (x, y, z) => cam.floorAt(...world.spot(x, y), z),
    yOf: id => house.yOf(id),
    /** What of the rooms is seen there: { wall } or { level, floor: [x, y] }, the nearest; null in the sky. */
    roomAt(x, y) {
      const wall = world.wallAt(x, y)
      let best = wall && { far: wall.far, wall: wall.id }
      for (const f of house.shown) {
        const p = world.planeAt(x, y, f.y)
        const far = p && camera.position.distanceTo(new THREE.Vector3(p[0], f.y, p[1]))
        if (p && (!best || far < best.far) && f.view.rooms.some(r => inside(r.outline, p.map(v => v * 1000)))) best = { far, level: f.id, floor: p }
      }
      return best
    },
    /** What is drawn apart as it would be: false when nothing is, or something else. */
    try(items, off) { const did = house.try(items, off); if (did) stale = 2; return did },
    dispose() {
      gone = true
      crowd?.all.pictures.dispose()
      for (const f of [...people.values(), ...benches.values(), ...trays.values()]) f.dispose()
      house.dispose()
      mats.dispose()
      surroundings.dispose()
      lens.dispose()
      shine.dispose()
      bounced.dispose()
      for (const m of [hole, off, lit]) m.dispose()
      lit.map.dispose()
      sun.shadow.map?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
  callThings()
  return world
}

/** What a till or kiosk that is on shows: buttons with no words, as its own screen isn't shown here. */
export function litScreen() {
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

/**
 * What steel, glass and a wiped floor give back: a kitchen's ceiling with its
 * long lamps, warm walls, a window's cool light on one side and a dark floor.
 */
export function reflected(renderer) {
  const scene = new THREE.Scene()
  const made = []
  const put = (geometry, colours, x = 0, y = 0, z = 0) => {
    const materials = colours.map(([colour, times = 1]) => new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(times), side: THREE.DoubleSide }))
    const m = new THREE.Mesh(geometry, materials.length > 1 ? materials : materials[0])
    m.position.set(x, y, z)
    scene.add(m)
    made.push(geometry, ...materials)
  }
  const [wall, ceiling, floor] = [[0xdcd9d4, 1.1], [0xeae8e4, 1.2], [0xb0aba5]]
  put(new THREE.BoxGeometry(16, 7, 16), [wall, [0xcfd5de, 1.1], ceiling, floor, wall, [0xd0cac2]], 0, 1.5, 0)
  for (const x of [-4.5, -1.5, 1.5, 4.5]) put(new THREE.BoxGeometry(0.5, 0.1, 12), [[0xfff0d8, 7]], x, 4.85, 0)
  put(new THREE.BoxGeometry(0.1, 3, 9), [[0xb9d0ff, 3.2]], 7.9, 2, 0)
  put(new THREE.BoxGeometry(9, 2.4, 0.1), [[0xffd0a4, 2.4]], 0, 1.8, 7.9)
  // Doorways and what stands about: without something dark a flat side of steel is one grey.
  for (const [x, z] of [[-7.8, -3], [-7.8, 4], [3, -7.8], [-5, -7.8], [7.7, -6.5]]) put(new THREE.BoxGeometry(1.6, 3.2, 1.6), [[0x3a3836]], x, -0.4, z)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const out = pmrem.fromScene(scene, 0.03)
  pmrem.dispose()
  for (const m of made) m.dispose()
  return out
}
