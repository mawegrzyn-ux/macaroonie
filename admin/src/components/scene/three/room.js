// A floor plan as a 3D room (docs/RESTAURANT_SCENE.md, How it is drawn): the
// floors, the walls and every thing on it. What never moves is joined into one
// shape a material, so a full restaurant is some thirty shapes to draw. The
// plan's x, y (down the sheet) and z (up) are three.js's x, z and y.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { footprintOf, frameOf, heightsOf, slotsOf } from '@shared/scene/frame.js'
import { SOLID } from './lens.js'
import { makeAir } from './air.js'
import { builderOf, toolsFor } from './kinds.js'

const WHITE = new THREE.Color(1, 1, 1)
const ON_LEGS = new Set(['roundTable', 'slatStool', 'rack', 'drinksTower'])
// Flat things that hang on a wall, and go when it goes.
const ON_WALLS = new Set(['accentPanel', 'wallSign', 'videoWall', 'insectKiller', 'plainDoor', 'electricCupboard'])
const CUT = 1.1 // a wall between two rooms is cut to this height, or it would hide the room behind it
const POSTS = 2.1 // metres between a window's posts
const FOOT = 0.55 // metres of floor in a wall's shade
const FLAT_UP = 0.012 // a zone's floor above its room's, so neither shows through

/**
 * Lays a finish's picture on a shape at its true size, whatever the shape's own: from the front,
 * the side or above as each triangle faces, along the shape's longer way (`way`, an angle, for an outline
 * that lies any way it likes). No two start at the same spot.
 */
function lay(g, { across, tall }, start, way) {
  const [p, n] = [g.attributes.position, g.attributes.normal]
  g.computeBoundingBox()
  const long = g.boundingBox.getSize(new THREE.Vector3()).toArray()
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i += 3) {
    const [nx, ny, nz] = [0, 1, 2].map(a => n.getComponent(i, a) + n.getComponent(i + 1, a) + n.getComponent(i + 2, a))
    if (way != null) {
      // Along its longest side on top, along each side round it.
      const flat = Math.abs(ny) > Math.hypot(nx, nz)
      const a = flat ? way : Math.atan2(nx, -nz)
      const [c, s] = [Math.cos(a), Math.sin(a)]
      for (let k = i; k < i + 3; k += 1) {
        const [x, z] = [p.getX(k), p.getZ(k)]
        uv[k * 2] = (x * c + z * s) / across + start
        uv[k * 2 + 1] = (flat ? z * c - x * s : p.getY(k)) / across * tall + start * 3.7
      }
      continue
    }
    const off = Math.abs(nx) > Math.abs(ny) && Math.abs(nx) > Math.abs(nz) ? 0 : Math.abs(ny) > Math.abs(nz) ? 1 : 2
    let [u, v] = [[2, 1], [0, 2], [0, 1]][off]
    if (long[v] > long[u]) [u, v] = [v, u]
    for (let k = i; k < i + 3; k += 1) {
      uv[k * 2] = p.getComponent(k, u) / across + start
      uv[k * 2 + 1] = p.getComponent(k, v) / across * tall + start * 3.7
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

/** Joins a group's shapes by material, each in its own tint. The group is emptied. */
function bake(group, { cast = true } = {}) {
  group.updateMatrixWorld(true)
  const sorts = new Map()
  group.traverse(m => {
    if (!m.isMesh) return
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
    m.geometry.dispose()
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
    g.clearGroups()
    if (m.material.userData.across) { const at = m.matrixWorld.elements; lay(g, m.material.userData, Math.abs(at[12] * 3.17 + at[13] * 1.31 + at[14] * 7.73) % 1, m.userData.way) }
    g.applyMatrix4(m.matrixWorld)
    const tint = m.userData.tint === undefined ? WHITE : new THREE.Color(m.userData.tint)
    const n = g.attributes.position.count
    const colours = new Float32Array(n * 3)
    for (let i = 0; i < n; i += 1) tint.toArray(colours, i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    if (!sorts.has(m.material)) sorts.set(m.material, [])
    sorts.get(m.material).push(g)
  })
  const out = new THREE.Group()
  for (const [material, list] of sorts) {
    const m = new THREE.Mesh(mergeGeometries(list), material)
    for (const g of list) g.dispose()
    const solid = !material.transparent && !material.isMeshBasicMaterial
    m.castShadow = cast && solid
    m.receiveShadow = solid
    if (cast && solid && !material.alphaTest) m.layers.enable(SOLID)
    m.matrixAutoUpdate = false
    out.add(m)
  }
  return out
}

const outlineShape = pts => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, -y)))
const scaleUv = (g, x, y) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * x, uv.getY(i) * y); return g }
function mesh(parent, geometry, material, tint) {
  const m = new THREE.Mesh(geometry, material)
  m.userData.tint = tint
  parent.add(m)
  return m
}
/** An outline standing from one height to another, in the plan's own metres. */
function block(pts, bottom, top, grow = 0) {
  const g = new THREE.ExtrudeGeometry(outlineShape(pts), { depth: Math.max(0.002, top - bottom - (grow ? 0.02 : 0)), bevelEnabled: grow > 0, bevelSize: grow, bevelThickness: 0.01, bevelSegments: 2 })
  g.rotateX(-Math.PI / 2)
  g.translate(0, bottom + (grow ? 0.01 : 0), 0)
  return g
}
const metres = pts => pts.map(p => p.map(v => v / 1000))
/** Which way an outline's longest side runs. */
const wayOf = pts => pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return [Math.hypot(q[0] - p[0], q[1] - p[1]), Math.atan2(q[1] - p[1], q[0] - p[0])] }).sort((a, b) => b[0] - a[0])[0][1]

function floors(plan, mats, into) {
  for (const room of plan.rooms) {
    const up = (room.z || 0) / 1000
    const pts = metres(room.outline)
    mesh(into, block(pts, -0.26, up - 0.001), mats.finish('matte'), 0x33271f)
    const put = (outline, name, y) => {
      const material = mats.floor(name)
      const g = new THREE.ShapeGeometry(outlineShape(outline))
      g.rotateX(-Math.PI / 2)
      g.translate(0, y, 0)
      mesh(into, scaleUv(g, 1 / material.userData.metres, material.userData.tall / material.userData.metres), material)
    }
    put(pts, room.floor, up)
    for (const zone of room.zones || []) put(metres(zone.outline), zone.floor, up + FLAT_UP)
  }
}

const inside = (pts, [x, y]) => {
  let odd = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [[ax, ay], [bx, by]] = [pts[i], pts[j]]
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) odd = !odd
  }
  return odd
}

/**
 * One wall, with the way its inside looks: it is left out while the camera is
 * behind it. One with another room behind it is cut low. `hang(thing)` puts a
 * thing on it: true when it is taken.
 */
function wallOf(wall, mats, rooms, foot) {
  const [p, q] = metres(wall.line)
  const [ex, ey] = [q[0] - p[0], q[1] - p[1]]
  const long = Math.hypot(ex, ey)
  if (long < 0.01) return null
  const [lo, full] = (wall.z || [0, 2600]).map(v => v / 1000)
  const thick = Math.min(0.5, Math.max(0.05, (wall.thick || 100) / 1000))
  // The inside is on the right of the line as it is walked on the sheet (y down).
  const n = [-ey / long, ex / long]
  const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
  const roomAt = by => rooms.findIndex(r => inside(r, [mid[0] + n[0] * by, mid[1] + n[1] * by]))
  const [here, behind] = [roomAt(0.2), roomAt(-0.3)]
  const between = here >= 0 && behind >= 0 && here !== behind
  const hi = between ? Math.min(full, Math.max(CUT, lo)) : full
  const g = new THREE.Group()
  g.position.set((p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2)
  g.rotation.y = Math.atan2(n[0], n[1])
  const things = new THREE.Group()
  const out = { group: new THREE.Group(), n, mid, things }
  const done = () => { out.group.add(bake(g)); return out }
  /** Takes a flat thing that hangs on this wall: it is built into `things`. */
  out.hangs = f => {
    const [dx, dy] = [f.mid[0] - mid[0], f.mid[1] - mid[1]]
    return Math.abs(f.n[0] * n[0] + f.n[1] * n[1]) > 0.97 && Math.abs(dx * n[0] + dy * n[1]) < 0.3 && Math.abs(dx * ex + dy * ey) / long < long / 2
  }
  out.between = between
  out.finish = () => { if (between) things.clear(); else if (things.children.length) out.group.add(bake(things)) }
  if (hi - lo < 0.02) return done()
  const material = mats.wall(wall.finish)
  if (here >= 0 && lo < 0.1 && !material.userData.glass) {
    const dark = new THREE.PlaneGeometry(long, FOOT).rotateX(-Math.PI / 2)
    mesh(g, dark, foot, 0x000000).position.set(0, lo + FLAT_UP + 0.003, FOOT / 2)
  }
  if (material.userData.glass) {
    const pane = mesh(g, new THREE.BoxGeometry(long, hi - lo, 0.02), material)
    pane.position.set(0, (lo + hi) / 2, -thick / 2)
    const bar = (w, h, x, y) => mesh(g, new THREE.BoxGeometry(w, h, thick), mats.finish('metal'), 0x4a5057).position.set(x, y, -thick / 2)
    for (const y of [lo + 0.05, hi - 0.03]) bar(long, y < 1 ? 0.1 : 0.06, 0, y)
    const k = Math.max(1, Math.round(long / POSTS))
    for (let i = 0; i <= k; i += 1) bar(0.05, hi - lo, -long / 2 + i * long / k, (lo + hi) / 2)
    return done()
  }
  const slab = mesh(g, scaleUv(new THREE.BoxGeometry(long, hi - lo, thick), long / material.userData.metres, (hi - lo) / material.userData.metres), material)
  slab.position.set(0, (lo + hi) / 2, -thick / 2)
  const wood = (w, h, d, x, y, z) => mesh(g, new THREE.BoxGeometry(w, h, d), mats.finish('darkWood')).position.set(x, y, z)
  wood(long + 0.04, 0.07, thick + 0.06, 0, hi + 0.035, -thick / 2)
  if (lo < 0.1 && hi > 1.8) {
    // Plastered walls have boards along the foot, the others a skirting.
    if (['tile', 'green', 'panel', 'brick'].includes(wall.finish)) mesh(g, new THREE.BoxGeometry(long, 0.1, 0.02), mats.finish('metal'), 0x5c6267).position.set(0, lo + 0.05, 0.01)
    else {
      const k = Math.max(1, Math.round(long / 0.32))
      for (let i = 0; i < k; i += 1) wood(long / k - 0.015, 1, 0.022, -long / 2 + (i + 0.5) * long / k, lo + 0.5, 0.011)
      wood(long, 0.05, 0.05, 0, lo + 1.02, 0.025)
    }
  }
  return done()
}

/** The soft dark where a thing meets the floor. */
function softShadow() {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 64
  const g = c.getContext('2d')
  const image = g.createImageData(64, 64)
  for (let y = 0; y < 64; y += 1) {
    for (let x = 0; x < 64; x += 1) {
      const edge = v => Math.max(0, Math.min(1, Math.min(v, 63 - v) / 13))
      const s = v => v * v * (3 - 2 * v)
      image.data[(y * 64 + x) * 4 + 3] = 150 * s(edge(x)) * s(edge(y))
    }
  }
  g.putImageData(image, 0, 0)
  return new THREE.CanvasTexture(c)
}

/** The shade along the foot of a wall: darkest where the floor ends. */
function wallShadow() {
  const c = document.createElement('canvas')
  c.width = 4
  c.height = 64
  const g = c.getContext('2d')
  const fade = g.createLinearGradient(0, 0, 0, 64)
  for (const [at, a] of [[0, 0.5], [0.12, 0.34], [0.4, 0.13], [1, 0]]) fade.addColorStop(at, `rgba(0,0,0,${a})`)
  g.fillStyle = fade
  g.fillRect(0, 0, 4, 64)
  return new THREE.CanvasTexture(c)
}

/**
 * Builds the room: { group, walls, slots, devices, lights, air, picks, corners, dispose() }.
 * `slots` are the real screens' faces by place, `devices` the tills' (each its list of faces) by item id;
 * `picks` are plain shapes for finding what was tapped, never drawn.
 */
export function buildRoom(plan, mats) {
  const group = new THREE.Group()
  const fixed = new THREE.Group()
  const accent = plan.accent ?? 0x9a3222
  const picks = []
  const lights = []
  const [airs, lamps] = [[], []]
  const devices = new Map()
  const pick = (geometry, data) => { const m = new THREE.Mesh(geometry); m.userData = data; picks.push(m); return m }

  floors(plan, mats, fixed)
  const [shade, foot] = [softShadow(), wallShadow()].map(map => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, vertexColors: true }))
  const dark = new THREE.Group()
  const outlines = plan.rooms.map(r => metres(r.outline))
  const walls = (plan.walls || []).map(w => wallOf(w, mats, outlines, foot)).filter(Boolean)

  for (const item of plan.items || []) {
    const f = frameOf(item)
    const [z1, z2] = heightsOf(item)
    const own = new THREE.Group()
    own.position.set(f.mid[0], 0, f.mid[1])
    own.rotation.y = Math.atan2(f.n[0], f.n[1])
    const wall = ON_WALLS.has(item.kind) && item.solid === false ? walls.find(w => w.hangs(f)) : null
    ;(wall ? wall.things : fixed).add(own)
    const t = toolsFor(own, mats, item, f, [z1, Math.min(z2, item.kind === 'staircase' ? plan.high || 3 : z2)], accent)
    const pts = footprintOf(item)
    builderOf(item.kind)(t, {
      flat: (finish, tint, top, bottom = 0, grow = 0) => { mesh(fixed, block(pts, bottom, top, grow), mats.finish(finish), tint).userData.way = wayOf(pts) },
      // Boards along every side of an outline, on both faces of the line: only the outer ones show.
      panels: ([finish, tint]) => pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length]
        const long = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (long < 0.15) return
        const side = new THREE.Group()
        side.position.set((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2)
        side.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0])
        fixed.add(side)
        const put = (w, h, d, x, y, look, colour) => mesh(side, new THREE.BoxGeometry(w, h, d), mats.finish(look), colour).position.set(x, y, 0)
        const n = Math.max(1, Math.round(long / 0.5))
        for (let k = 0; k < n; k += 1) put(long / n - 0.1, (z2 - z1) * 0.62, 0.045, -long / 2 + (k + 0.5) * long / n, z1 + (z2 - z1) * 0.5, finish, tint)
        put(long + 0.05, 0.1, 0.06, 0, z1 + 0.05, 'darkWood')
      }),
    })
    if (t.faces.length) {
      own.updateMatrixWorld(true)
      for (const face of t.faces) { face.applyMatrix4(own.matrixWorld); face.layers.enable(SOLID); group.add(face) }
      devices.set(item.id, t.faces)
    }
    own.updateMatrixWorld(true)
    const there = l => ({ ...l, at: own.localToWorld(new THREE.Vector3(l.x, l.y, l.z)) })
    const turned = (x, z) => new THREE.Vector3(x, 0, z).applyQuaternion(own.quaternion)
    lights.push(...t.lights.map(there))
    lamps.push(...t.lamps.map(there))
    airs.push(...t.airs.map(e => ({ ...there(e), ...(e.over ? { across: turned(e.over[0], 0), along: turned(0, e.over[1]) } : {}) })))

    const m = pick(f.outline ? block(pts, z1, z2) : new THREE.BoxGeometry(Math.max(f.size[0], 0.05), Math.max(z2 - z1, 0.05), Math.max(f.size[1], 0.05)), { item: item.id, wall })
    if (!f.outline) { m.position.set(f.mid[0], (z1 + z2) / 2, f.mid[1]); m.rotation.y = own.rotation.y }
    if (item.solid !== false && !f.outline && !ON_LEGS.has(item.kind) && z1 < 0.3 && z2 > 0.1) {
      const g = new THREE.PlaneGeometry(f.size[0] + 0.34, f.size[1] + 0.34)
      g.rotateX(-Math.PI / 2)
      const s = mesh(dark, g, shade, 0x000000)
      s.position.set(f.mid[0], FLAT_UP + 0.006, f.mid[1])
      s.rotation.y = own.rotation.y
    }
  }
  group.add(bake(fixed), bake(dark, { cast: false }))

  for (const w of walls) { w.finish(); group.add(w.group) }

  // Each real screen's face: dark, or a hole in the picture the page behind shows through (world.js).
  const slots = slotsOf(plan).map(slot => {
    const g = new THREE.BufferGeometry()
    const at = (a, b) => slot.o.map((v, i) => v + slot.u[i] * a + slot.v[i] * b)
    g.setAttribute('position', new THREE.Float32BufferAttribute([at(0, 1), at(1, 1), at(1, 0), at(0, 0)].flatMap(([x, y, z]) => [x, z, y]), 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.computeVertexNormals()
    const face = new THREE.Mesh(g)
    face.layers.enable(SOLID)
    group.add(face)
    pick(g.clone(), { screen: slot.key, item: slot.item })
    return { ...slot, face }
  })
  for (const m of picks) m.updateMatrixWorld(true)

  const [x1, y1, x2, y2] = plan.view.map(v => v / 1000)
  // How far a screen's light goes round it: a menu board's more than a till's.
  const air = makeAir({ airs, lamps, lit: slots.map(s => ({ ...s, margin: Math.min(0.32, Math.min(s.wide, s.tall) * 0.42) })), box: [x1, y1, x2, y2], within: p => outlines.some(o => inside(o, p)) })
  group.add(air.group)
  const high = plan.high || 3
  // What the camera must have in the picture: the rooms, not the square round them.
  const kept = outlines.flat().filter(([x, y]) => x >= x1 - 0.01 && x <= x2 + 0.01 && y >= y1 - 0.01 && y <= y2 + 0.01)
  const corners = (kept.length > 2 ? kept : [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]).flatMap(([x, y]) => [[x, y, 0], [x, y, high]])
  return {
    group, walls, slots, devices, lights, air, picks, corners, box: [x1, y1, x2, y2], high,
    dispose() {
      air.dispose()
      group.traverse(m => m.geometry?.dispose())
      for (const m of picks) m.geometry.dispose()
      for (const m of [shade, foot]) { m.map.dispose(); m.dispose() }
    },
  }
}
