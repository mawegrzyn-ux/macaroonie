// One level of a floor plan (onLevel(), shared/scene/floor.js) as a 3D room (docs/RESTAURANT_SCENE.md, How it is drawn): the
// floors, the walls and every thing on it. What never moves is joined into one
// shape a material, so a full restaurant is some thirty shapes to draw. The
// plan's x, y (down the sheet) and z (up) are three.js's x, z and y.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { footprintOf, frameOf, heightsOf, leanOf, slotsOf, solidsOf } from '@shared/scene/frame.js'
import { TRIMS, layersOf } from '@shared/scene/finishes.js'
import { holesOf, wallPieces } from '@shared/scene/floor.js'
import { onLegs } from '@shared/scene/made.js'
import { isWallPiece } from '@shared/scene/piece.js'
import { isPlatform, platformOf, raisedAt } from '@shared/scene/raised.js'
import { along, cutOut, far, inside, rightWay, sidesOf, toLine } from '@shared/scene/shape.js'
import { standsOn } from '@shared/scene/things.js'
import { SOLID } from './lens.js'
import { wallPiece } from './piece.js'
import { makeAir } from './air.js'
import { builderOf, toolsFor } from './kinds.js'

const WHITE = new THREE.Color(1, 1, 1)
const ON_LEGS = new Set(['roundTable', 'slatStool', 'rack', 'drinksTower', 'paddedChair', 'woodenChair', 'plasticChair', 'armchair', 'highStool', 'roundStool', 'metalChair', 'mouldedChair', 'childChair', 'diningTable', 'highTable', 'windowBar', 'lowTable', 'picnicTable', 'patioHeater', 'wireShelving', 'storeShelves', 'rinseSink', 'hoodWasher', 'butcherBlock', 'barrier', 'bikeRack', 'parkBench', 'pavementSign', 'wetFloor', 'washBasins', 'toiletRails'])
// Flat things that hang on a wall, and go when it goes.
const ON_WALLS = new Set(['accentPanel', 'logo', 'picture', 'wallSign', 'wallLamp', 'wineRack', 'potRail', 'soapTowels', 'glassDoor', 'swingDoor', 'stripCurtain', 'shopFront', 'rollerShutter', 'awning', 'radiator', 'airCon', 'urinal', 'babyTable', 'handDryer', 'mirror', 'toiletSign', 'neonSign', 'neonPicture', 'hangingSign', 'menuBoard', 'wallClock', 'greenWall', 'lightStrip', 'fireExtinguisher', 'fireBlanket', 'alarmButton', 'exitSign', 'firstAid', 'handNotice', 'securityCamera', 'videoWall', 'insectKiller', 'plainDoor', 'electricCupboard', 'doorway', 'window', 'hatch'])
export const CUT = 1.1 // a wall between two rooms is cut to this height, or it would hide the room behind it
const POSTS = 2.1 // metres between a window's posts
const RAILS = 3 // and between the rails across a high one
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
export function bake(group, { cast = true } = {}) {
  group.updateMatrixWorld(true)
  const sorts = new Map()
  group.traverse(m => {
    if (!m.isMesh) return
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
    m.geometry.dispose()
    const dyed = m.userData.dyed && g.attributes.color // each of its points has a colour of its own
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name) && !(dyed && name === 'color')) g.deleteAttribute(name)
    g.clearGroups()
    if (m.material.userData.across) { const at = m.matrixWorld.elements; lay(g, m.material.userData, Math.abs(at[12] * 3.17 + at[13] * 1.31 + at[14] * 7.73) % 1, m.userData.way) }
    g.applyMatrix4(m.matrixWorld)
    if (!dyed) {
      const tint = m.userData.tint === undefined ? WHITE : new THREE.Color(m.userData.tint)
      const n = g.attributes.position.count
      const colours = new Float32Array(n * 3)
      for (let i = 0; i < n; i += 1) tint.toArray(colours, i * 3)
      g.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    }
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
/** Lays a finish made of numbers on a shape that says where each point is on it in metres: whole tiles from `start`, `turn`ed. */
export function layLook(g, { wide, tall, stands, turn }, start = [0, 0]) {
  const uv = g.attributes.uv
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  for (let i = 0; i < uv.count; i += 1) {
    const [x, y] = [uv.getX(i) - start[0], uv.getY(i) - start[1]]
    const [u, v] = stands ? [y, x] : [x * c + y * s, y * c - x * s]
    uv.setXY(i, u / wide, v / tall)
  }
  return g
}
export const scaleUv = (g, x, y) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * x, uv.getY(i) * y); return g }
export function mesh(parent, geometry, material, tint) {
  const m = new THREE.Mesh(geometry, material)
  m.userData.tint = tint
  parent.add(m)
  return m
}
/** An outline standing from one height to another, in the plan's own metres. */
export function block(pts, bottom, top, grow = 0) {
  const g = new THREE.ExtrudeGeometry(outlineShape(pts), { depth: Math.max(0.002, top - bottom - (grow ? 0.02 : 0)), bevelEnabled: grow > 0, bevelSize: grow, bevelThickness: 0.01, bevelSegments: 2 })
  g.rotateX(-Math.PI / 2)
  g.translate(0, bottom + (grow ? 0.01 : 0), 0)
  return g
}
/** What runs along the foot of a wall made of numbers; null for a ready made one, which has its own. */
const plainFoot = f => (f && typeof f === 'object' ? { paint: 'white', sheets: 'steel' }[f.sort] || 'none' : null)
const metres = pts => pts.map(p => p.map(v => v / 1000))
/** Which way an outline's longest side runs. */
const wayOf = pts => pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return [Math.hypot(q[0] - p[0], q[1] - p[1]), Math.atan2(q[1] - p[1], q[0] - p[0])] }).sort((a, b) => b[0] - a[0])[0][1]

/** Upright strips along some lines, seen from the right of each as it is walked on the sheet. */
function edges(lines, bottom, top) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(lines.flatMap(([a, b]) => [a[0], bottom, a[1], b[0], bottom, b[1], b[0], top, b[1], a[0], top, a[1]]), 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(lines.flatMap(() => [0, 0, 1, 0, 1, 1, 0, 1]), 2))
  g.setIndex(lines.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map(k => i * 4 + k)))
  g.computeVertexNormals()
  return g
}
/** An outline seen from under it. */
function underside(pts, y) {
  const g = new THREE.ShapeGeometry(outlineShape(pts)).rotateX(-Math.PI / 2).translate(0, y, 0)
  const at = g.index.array
  for (let i = 0; i < at.length; i += 3) [at[i + 1], at[i + 2]] = [at[i + 2], at[i + 1]]
  g.computeVertexNormals()
  return g
}
/** A piece of a cut floor a hair larger than it is: two side by side, with other corners along the line, would show a crack. */
const wider = pts => pts.map((p, i) => {
  // Out from both its sides, no further than a centimetre at a sharp corner.
  const [a, c] = [pts[(i + pts.length - 1) % pts.length], pts[(i + 1) % pts.length]]
  const [n, m] = [[a, p], [p, c]].map(([u, v]) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; return [(v[1] - u[1]) / l, (u[0] - v[0]) / l] })
  const by = 0.003 / Math.max(0.3, 1 + n[0] * m[0] + n[1] * m[1])
  return [p[0] + (n[0] + m[0]) * by, p[1] + (n[1] + m[1]) * by]
})

function floors(plan, mats, into) {
  const holes = holesOf(plan)
  const pieces = (pts, more = holes) => (more.length ? cutOut(pts, more) : [pts])
  const put = (outline, name, y, more = holes) => {
    const material = mats.floor(name)
    for (const p of pieces(outline, more)) {
      const g = new THREE.ShapeGeometry(outlineShape(more.length ? wider(p) : p))
      g.rotateX(-Math.PI / 2)
      g.translate(0, y, 0)
      // Tiles start whole at the room's first corner.
      mesh(into, material.userData.look ? layLook(g, material.userData, [outline[0][0], -outline[0][1]]) : scaleUv(g, 1 / material.userData.metres, material.userData.tall / material.userData.metres), material)
    }
  }
  for (const room of plan.rooms) {
    const up = (room.z || 0) / 1000
    const pts = metres(room.outline)
    // Its underside, and its edge round it and round each hole. Nothing between two pieces: that would throw a line of shade on the floor.
    const over = plan.levels?.length && plan.levels[0].id !== plan.level // the ceiling of the level under it
    for (const p of pieces(pts)) mesh(into, underside(p, -0.26), mats.finish('matte'), over ? room.under ?? 0xcfc6b6 : 0x33271f)
    mesh(into, edges([...sidesOf(rightWay(pts)).map(([a, b]) => [b, a]), ...holes.flatMap(h => sidesOf(rightWay(h))).filter(s => inside(pts, along(...s, 0.5)))], -0.26, up - 0.001), mats.finish('matte'), 0x33271f)
    put(pts, room.floor, up)
    for (const zone of room.zones || []) put(metres(zone.outline), zone.floor, up + FLAT_UP)
  }
  // The tops of the raised floors: as the floor they stand on, or a floor of their own. Where two are as high one is drawn.
  const tops = []
  for (const item of plan.items.filter(isPlatform)) {
    const { mid, tiers } = platformOf(item)
    const at = mid.map(v => v * 1000)
    const room = plan.rooms.find(r => inside(r.outline, at))
    const floor = item.options?.floor || room?.zones?.findLast(z => inside(z.outline, at))?.floor || room?.floor || 'stone'
    tiers.forEach(({ up, pts }, k) => {
      const own = [...holes, ...(tiers[k + 1] ? [tiers[k + 1].pts] : []), ...tops.filter(t => Math.abs(t.up - up) < 0.005).map(t => t.pts)]
      put(pts, floor, up, own)
      tops.push({ up, pts })
    })
  }
}

const OPEN = 0x2a2b2e // what an open ceiling is painted
const CEILING = {
  plaster: c => ({ sort: 'paint', colour: c.colour ?? 0xf0ebe0 }),
  panels: c => ({ sort: 'tiles', size: [590, 590], joint: 10, bond: 'stack', colour: c.colour ?? 0xf1efe9, grout: 0xa9a9a6, shine: 'matt' }),
  slats: () => ({ sort: 'slats', wide: 60, gap: 40, colour: 0xb98a56, back: 0x17181a, of: 'oak' }),
  open: c => ({ sort: 'paint', colour: c.colour ?? OPEN }),
}
/** The ceilings of a level's rooms, seen from under them only. */
function ceilings(plan, mats) {
  const into = new THREE.Group()
  const holes = plan.above || []
  /** On top of the walls round it that face into it, where these are lower than the level is high. */
  const over = pts => {
    const round = (plan.walls || []).map(w => ({ w, line: metres(w.line) })).filter(({ w, line }) => !w.inner && sidesOf(pts).some(s => toLine(along(...line, 0.5), s).far < 0.3))
    const own = round.filter(({ line: [a, b] }) => { const [m, long] = [along(a, b, 0.5), far(a, b) || 1]; return inside(pts, [m[0] - (b[1] - a[1]) / long * 0.4, m[1] + (b[0] - a[0]) / long * 0.4]) })
    const tops = (own.length ? own : round).map(({ w }) => (w.z?.[1] ?? 2600) / 1000)
    return Math.min(plan.high || 3, tops.length ? Math.max(...tops) : Infinity) - 0.01
  }
  for (const room of plan.rooms) {
    if (!room.ceiling) continue
    const pts = metres(room.outline)
    const y = over(pts)
    const material = mats.floor(CEILING[room.ceiling.look](room.ceiling))
    for (const p of holes.length ? cutOut(pts, holes) : [pts]) mesh(into, layLook(underside(p, y), material.userData, [pts[0][0], -pts[0][1]]), material)
    if (room.ceiling.look !== 'open') continue
    // A duct and two trays of cables the long way, as far as the room goes on each line.
    const [x1, y1, x2, y2] = [0, 1].map(k => Math.min(...pts.map(p => p[k]))).concat([0, 1].map(k => Math.max(...pts.map(p => p[k]))))
    const long = x2 - x1 >= y2 - y1
    const [from, to, low, high] = long ? [x1, x2, y1, y2] : [y1, y2, x1, x2]
    for (const [at, r] of [[0.5, 0.17], [0.22, 0], [0.78, 0]]) {
      const side = low + (high - low) * at
      const n = Math.max(2, Math.round((to - from) / 0.2))
      const spots = Array.from({ length: n }, (_, i) => from + (i + 0.5) * (to - from) / n).filter(v => inside(pts, long ? [v, side] : [side, v]))
      if (spots.length < 5) continue
      const [a, b] = [spots[0], spots.at(-1)]
      const g = r ? new THREE.CylinderGeometry(r, r, b - a, 20).rotateZ(Math.PI / 2) : new THREE.BoxGeometry(b - a, 0.05, 0.16)
      if (!long) g.rotateY(Math.PI / 2)
      const m = mesh(into, g, mats.finish('metal'), r ? 0xb9bec3 : 0x6c7176)
      m.position.set(long ? (a + b) / 2 : side, y - (r ? 0.4 : 0.25), long ? side : (a + b) / 2)
    }
  }
  return bake(into, { cast: false })
}

/** A straight piece of a wall's trim, or of its dark wood for none. */
export function plank(g, mats, trim, w, h, d, x, y, z) {
  const look = trim === TRIMS.none ? 'darkWood' : trim.metal ? 'metal' : trim.colour == null ? 'wood' : 'satin'
  mesh(g, new THREE.BoxGeometry(w, h, d), mats.finish(look), trim.colour ?? undefined).position.set(x, y, z)
}
/** What runs along the foot of a face of a wall, `w` wide with its middle at `x`: on its front at `z`, or its back (`by` -1). `high(x)`: how high the wall is there. */
export function footing(g, mats, wall, { x, w, low, z, by, high }) {
  // What was picked for its foot, or what goes with what it is made of there. Plastered walls have boards, the others a skirting.
  const foot = wall.foot || (wall.band?.from === 0 ? 'none' : plainFoot(wall.finish))
  if (foot) { if (foot !== 'none') plank(g, mats, TRIMS[foot], w, 0.1, 0.02, x, low + 0.05, z + 0.01 * by); return }
  if (['tile', 'green', 'panel', 'brick'].includes(wall.finish)) { mesh(g, new THREE.BoxGeometry(w, 0.1, 0.02), mats.finish('metal'), 0x5c6267).position.set(x, low + 0.05, z + 0.01 * by); return }
  const k = Math.max(1, Math.round(w / 0.32))
  const at = Array.from({ length: k }, (_, i) => x - w / 2 + (i + 0.5) * w / k)
  const ups = at.map(v => Math.min(1, Math.min(...[-1, 0, 1].map(s => high(v + s * (w / k / 2 - 0.001)))) - low - 0.06))
  ups.forEach((up, i) => { if (up > 0.05) plank(g, mats, TRIMS.none, w / k - 0.015, up, 0.022, at[i], low + up / 2, z + 0.011 * by) })
  const least = Math.min(...ups)
  if (least > 0.05) plank(g, mats, TRIMS.none, w, 0.05, 0.05, x, low + least + 0.02, z + 0.025 * by)
}

/**
 * One wall, less its doors and windows, with the way its inside looks: it is left out while the camera is
 * behind it, unless it stands in a room (`inner`). One with another room behind it is cut low while it is seen
 * from above and whole to who walks inside (`tall(true)`). `hang(thing)` puts a thing on it: true when it is taken.
 */
function wallOf(wall, mats, rooms, foot, items) {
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
  const between = !!wall.inner || (here >= 0 && behind >= 0 && here !== behind)
  const pieces = wallPieces(wall, items).map(c => ({ from: c.from / 1000, to: c.to / 1000, low: c.low / 1000, high: c.high / 1000 }))
  const material = mats.wall(wall.finish)
  if (wall.band) mats.wall(wall.band.finish) // asked for now, also when the wall is built whole only later
  const things = new THREE.Group()
  const out = { id: wall.id, group: new THREE.Group(), n, mid, things, between, inner: !!wall.inner, clear: !!wall.lean && !!material.userData.glass, whole: !between }

  /** The wall up to a height. */
  function build(top) {
    const g = new THREE.Group()
    g.position.set(mid[0], 0, mid[1])
    g.rotation.y = Math.atan2(n[0], n[1])
    const wood = (...at) => plank(g, mats, TRIMS.none, ...at)
    const strip = (trim, ...at) => plank(g, mats, trim, ...at)
    for (const { from, to, low, high } of pieces) {
      const hi = Math.min(high, top)
      const [w, x] = [to - from, (from + to) / 2 - long / 2]
      if (hi - low < 0.02 || w < 0.01) continue
      if (here >= 0 && low < 0.1 && !material.userData.glass) {
        const dark = new THREE.PlaneGeometry(w, FOOT).rotateX(-Math.PI / 2)
        mesh(g, dark, foot, 0x000000).position.set(x, low + FLAT_UP + 0.003, FOOT / 2)
      }
      if (material.userData.glass) {
        // A front that leans is seen through from outside too, so its glass is clearer.
        const pane = mesh(g, new THREE.BoxGeometry(w, hi - low, 0.02), out.clear ? mats.finish('glass') : material, out.clear ? 0xb9d2dc : undefined)
        pane.position.set(x, (low + hi) / 2, -thick / 2)
        const bar = (bw, bh, bx, by) => mesh(g, new THREE.BoxGeometry(bw, bh, thick), mats.finish('metal'), TRIMS[wall.foot]?.colour ?? 0x4a5057).position.set(bx, by, -thick / 2)
        const rows = Math.max(1, Math.round((hi - low) / RAILS))
        for (const y of [low + 0.05, ...Array.from({ length: rows - 1 }, (_, i) => low + (i + 1) * (hi - low) / rows), hi - 0.03]) bar(w, y < 1 ? 0.1 : 0.06, x, y)
        const k = Math.max(1, Math.round(w / POSTS))
        for (let i = 0; i <= k; i += 1) bar(0.05, hi - low, x - w / 2 + i * w / k, (low + hi) / 2)
        continue
      }
      for (const layer of layersOf(wall, low * 1000, hi * 1000)) {
        const [z1, z2] = [layer.low / 1000, layer.high / 1000]
        const of = layer.finish === wall.finish ? material : mats.wall(layer.finish)
        const { look, metres: m } = of.userData
        const box = new THREE.BoxGeometry(w, z2 - z1, thick)
        const uv = box.attributes.uv
        // How far along the wall and up it each point is: a finish goes on from the piece beside it.
        for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * w + from, uv.getY(i) * (z2 - z1) + z1 - (look ? layer.from / 1000 : 0))
        mesh(g, look ? layLook(box, of.userData) : scaleUv(box, 1 / m, 1 / m), of).position.set(x, (z1 + z2) / 2, -thick / 2)
        // What closes the band, at its edges that aren't the wall's own.
        const trim = layer.band && TRIMS[wall.band.trim || 'none']
        if (layer.band && wall.band.trim && wall.band.trim !== 'none') for (const edge of [wall.band.from, wall.band.up]) {
          if (edge / 1000 > low + 0.001 && edge / 1000 < hi - 0.001) for (const z of out.inner ? [0.012, -thick - 0.012] : [0.012]) strip(trim, w, trim.metal ? 0.014 : 0.05, trim.metal ? 0.012 : 0.032, x, edge / 1000, z)
        }
      }
      // A board along its top, as over a wall cut low; not under a window or a door's lintel's own frame.
      if (hi >= Math.min(full, top) - 0.01) wood(w + (pieces.length > 1 ? 0 : 0.04), 0.07, thick + 0.06, x, hi + 0.035, -thick / 2)
      if (low < 0.1 && top > 1.8) for (const z of out.inner ? [0, -thick] : [0]) footing(g, mats, wall, { x, w, low, z, by: z ? -1 : 1, high: () => hi })
    }
    return leant(bake(g))
  }
  /** Leans it: its top stands out from its foot by wall.lean at either end. */
  function leant(g) {
    if (!wall.lean) return g
    const [a, b] = metres(wall.lean)
    for (const { geometry } of g.children) {
      const at = geometry.attributes.position
      for (let i = 0; i < at.count; i += 1) {
        const t = ((at.getX(i) - p[0]) * ex + (at.getZ(i) - p[1]) * ey) / (long * long)
        const up = (at.getY(i) - lo) / (full - lo)
        at.setX(i, at.getX(i) + (a[0] + (b[0] - a[0]) * t) * up)
        at.setZ(i, at.getZ(i) + (a[1] + (b[1] - a[1]) * t) * up)
      }
      geometry.computeVertexNormals()
    }
    return g
  }
  /** Takes a flat thing that hangs on this wall: it is built into `things`. */
  out.hangs = f => {
    const [dx, dy] = [f.mid[0] - mid[0], f.mid[1] - mid[1]]
    return Math.abs(f.n[0] * n[0] + f.n[1] * n[1]) > 0.97 && Math.abs(dx * n[0] + dy * n[1]) < Math.max(0.3, thick + 0.1) && Math.abs(dx * ex + dy * ey) / long < long / 2
  }
  const cut = between ? build(Math.max(CUT, lo)) : null
  const tall = new THREE.Group()
  if (cut) out.group.add(cut)
  out.group.add(tall)
  let made = false
  /** Whole, or cut low where a room is behind it: true when that changes what is seen. */
  out.tall = on => {
    if (!made && (on || !between)) { tall.add(build(full)); if (things.children.length) tall.add(bake(things)); made = true }
    if (!between || out.whole === on) return false
    out.whole = on
    cut.visible = !on
    tall.visible = on
    return true
  }
  out.finish = () => { out.tall(false); if (between) tall.visible = false }
  return out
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

/** From a thing's own frame (its front along +z, its heights as in its plan) to the room, as it stands, leans or lies, on a raised floor where it is on one. */
export function standing(item) {
  const f = frameOf(item)
  const lies = leanOf(item)
  const m = new THREE.Matrix4().makeTranslation(f.mid[0], (item.raised || 0) / 1000, f.mid[1]).multiply(new THREE.Matrix4().makeRotationY(Math.atan2(f.n[0], f.n[1])))
  if (!lies) return m
  return m.multiply(new THREE.Matrix4().makeTranslation(0, lies.about + lies.rise, 0)).multiply(new THREE.Matrix4().makeRotationX(lies.lean))
    .multiply(new THREE.Matrix4().makeRotationZ(-lies.tip)).multiply(new THREE.Matrix4().makeTranslation(0, -lies.about, 0))
}

/**
 * Builds the room: { group, ceiling (hidden until someone is inside), walls, slots, devices, lights, air, picks, moves, inHand, peeks, corners, dispose() }.
 * `slots` are the real screens' faces by place, `devices` the tills' (each its list of faces) by item id;
 * `picks` are plain shapes for finding what was tapped, never drawn, in `found`. `inHand` are the parts cooks take in hand
 * (station.js), by item id. `moves` are told how the lifts
 * and escalators are; `peeks` is what is seen through a hole while this level is shown alone, `roofs` what only someone inside sees.
 * `skip` (a Set of ids) is left out of it, as it is drawn on its own (house.js, `loose`): a hole it makes in a wall stays.
 */
export function buildRoom(plan, mats, skip = null) {
  const group = new THREE.Group()
  const fixed = new THREE.Group()
  const accent = plan.accent ?? 0x9a3222
  const picks = []
  const lights = []
  const [airs, lamps] = [[], []]
  const [moves, peeks, roofs] = [[], [], []]
  const found = new THREE.Group()
  const devices = new Map()
  const inHand = new Map()
  const pick = (geometry, data) => { const m = new THREE.Mesh(geometry); m.userData = data; picks.push(m); found.add(m); return m }

  floors(plan, mats, fixed)
  const [shade, foot] = [softShadow(), wallShadow()].map(map => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, vertexColors: true }))
  const dark = new THREE.Group()
  const outlines = plan.rooms.map(r => metres(r.outline))
  const walls = (plan.walls || []).map(w => wallOf(w, mats, outlines, foot, plan.items)).filter(Boolean)

  const things = skip ? { ...plan, items: plan.items.filter(i => !skip.has(i.id)) } : plan
  for (const item of things.items || []) {
    const f = frameOf(item)
    const [z1, z2] = heightsOf(item)
    const lies = leanOf(item)
    const own = new THREE.Group()
    own.applyMatrix4(standing(item))
    // What is drawn by its outline is drawn upright, and laid as the rest of it.
    const laid = (lies || item.raised) && standing(item).multiply(standing({ ...item, lean: 0, tip: 0, raised: 0 }).invert())
    const base = laid ? new THREE.Group() : fixed
    if (laid) { base.applyMatrix4(laid); fixed.add(base) }
    if (isWallPiece(item)) {
      const made = wallPiece(item, mats, outlines)
      walls.push(made)
      // Cut low it is tapped as far as it is seen.
      for (const [low, high, wall] of made.between ? [[z1, Math.min(z2, CUT), null], [Math.max(z1, CUT), z2, made]] : [[z1, z2, made]]) { const g = made.solid(low, high); if (g) pick(g, { item: item.id, wall }) }
      continue
    }
    const wall = (ON_WALLS.has(item.kind) || (['made', 'model'].includes(item.kind) && standsOn(item) === 'wall')) && item.solid === false ? walls.find(w => w.hangs(f)) : null
    ;(wall ? wall.things : fixed).add(own)
    const tools = () => Object.assign(toolsFor(own, mats, item, f, [z1, Math.min(z2, item.kind === 'staircase' ? plan.high || 3 : z2)], accent), { level: plan.level, plan, worked: !!plan.spots?.cooks?.some(round => round.includes(item.id)) })
    let t = tools()
    const pts = footprintOf(lies ? { ...item, lean: 0, tip: 0 } : item)
    const more = {
      flat: (finish, tint, top, bottom = 0, grow = 0) => { mesh(base, block(pts, bottom, top, grow), mats.finish(finish), tint).userData.way = wayOf(pts) },
      // Boards along every side of an outline, on both faces of the line: only the outer ones show.
      panels: ([finish, tint]) => pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length]
        const long = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (long < 0.15) return
        const side = new THREE.Group()
        side.position.set((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2)
        side.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0])
        base.add(side)
        const put = (w, h, d, x, y, look, colour) => mesh(side, new THREE.BoxGeometry(w, h, d), mats.finish(look), colour).position.set(x, y, 0)
        const n = Math.max(1, Math.round(long / 0.5))
        for (let k = 0; k < n; k += 1) put(long / n - 0.1, (z2 - z1) * 0.62, 0.045, -long / 2 + (k + 0.5) * long / n, z1 + (z2 - z1) * 0.5, finish, tint)
        put(long + 0.05, 0.1, 0.06, 0, z1 + 0.05, 'darkWood')
      }),
    }
    // One thing that can't be drawn is a plain box: it never takes the page with it.
    try { builderOf(item.kind)(t, more) } catch (e) { console.warn('Drawn as a box: ' + item.kind, e); own.clear(); t = tools(); builderOf(null)(t, more) }
    // What moves, or is seen only at times, is apart from what is joined.
    for (const { holder, own: made, name } of t.parts) {
      const place = new THREE.Group()
      place.position.copy(own.position)
      place.quaternion.copy(own.quaternion)
      place.add(holder)
      holder.traverse(m => { if (m.isInstancedMesh) m.layers.enable(SOLID) })
      if (made) holder.add(bake(made))
      if (name) { place.visible = false; (name === 'roof' ? roofs : peeks).push(place) }
      group.add(place)
    }
    moves.push(...t.moves)
    if (t.tools.length) inHand.set(item.id, t.tools)
    if (t.faces.length) {
      own.updateMatrixWorld(true)
      for (const face of t.faces) { face.applyMatrix4(own.matrixWorld); face.layers.enable(SOLID); group.add(face) }
      devices.set(item.id, t.faces)
    }
    own.updateMatrixWorld(true)
    const there = l => { const at = own.localToWorld(new THREE.Vector3(l.x, l.y, l.z)); if (l.floor) at.y = raisedAt(plan.items, [at.x, at.z]); return { ...l, at } }
    const turned = (x, z) => new THREE.Vector3(x, 0, z).applyQuaternion(own.quaternion)
    lights.push(...t.lights.map(there))
    lamps.push(...t.lamps.map(there))
    airs.push(...t.airs.map(e => ({ ...there(e), ...(e.over ? { across: turned(e.over[0], 0), along: turned(0, e.over[1]) } : {}) })))

    const seated = item.options?.seats > 0 // a table is tapped at its chairs too
    // One people walk into is tapped at its walls, so what stands in it can be tapped too.
    const parts = solidsOf(item)
    if (parts.length > 1) { for (const p of parts) { const m = pick(block(footprintOf(p), z1, Math.min(z2, z1 + CUT)), { item: item.id, wall }); if (laid) m.applyMatrix4(laid) } continue }
    const m = pick(f.outline || seated ? block(pts, z1, z2) : new THREE.BoxGeometry(Math.max(f.size[0], 0.05), Math.max(z2 - z1, 0.05), Math.max(f.size[1], 0.05)), { item: item.id, wall })
    if (!f.outline && !seated) { m.position.set(0, (z1 + z2) / 2, 0); m.applyMatrix4(standing(item)) }
    else if (laid) m.applyMatrix4(laid)
    if (item.solid !== false && !f.outline && !(ON_LEGS.has(item.kind) || item.kind === 'model' || (item.kind === 'made' && onLegs(item.options.made))) && z1 < 0.3 && z2 > 0.1) {
      const [l, r, b, d] = lies?.spread || [-f.size[0] / 2, f.size[0] / 2, -f.size[1] / 2, f.size[1] / 2]
      const g = new THREE.PlaneGeometry(r - l + 0.34, d - b + 0.34)
      g.rotateX(-Math.PI / 2)
      g.translate((l + r) / 2, 0, (b + d) / 2)
      const s = mesh(dark, g, shade, 0x000000)
      s.position.set(f.mid[0], FLAT_UP + 0.006 + (item.raised || 0) / 1000, f.mid[1])
      s.rotation.y = Math.atan2(f.n[0], f.n[1])
    }
  }
  const ceiling = ceilings(plan, mats)
  ceiling.visible = false
  group.add(bake(fixed), bake(dark, { cast: false }), ceiling)

  for (const w of walls) { w.finish(); group.add(w.group) }

  // Each real screen's face: dark, or a hole in the picture the page behind shows through (world.js).
  const slots = slotsOf(things).map(slot => {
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
  found.updateMatrixWorld(true)

  const [x1, y1, x2, y2] = plan.view.map(v => v / 1000)
  // How far a screen's light goes round it: a menu board's more than a till's.
  const air = makeAir({ airs, lamps, lit: slots.map(s => ({ ...s, margin: Math.min(0.32, Math.min(s.wide, s.tall) * 0.42) })), box: [x1, y1, x2, y2], within: p => outlines.some(o => inside(o, p)) })
  group.add(air.group)
  const high = plan.high || 3
  // What the camera must have in the picture: the rooms, not the square round them, and walls that lean out of it.
  const kept = outlines.flat().filter(([x, y]) => x >= x1 - 0.01 && x <= x2 + 0.01 && y >= y1 - 0.01 && y <= y2 + 0.01)
  const corners = (kept.length > 2 ? kept : [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]).flatMap(([x, y]) => [[x, y, 0], [x, y, high]])
    .concat((plan.walls || []).filter(w => w.lean).flatMap(w => { const [a, b] = [metres(w.line), metres(w.lean)]; return a.map(([x, y], i) => [x + b[i][0], y + b[i][1], w.z[1] / 1000]) }))
  return {
    group, ceiling, walls, slots, devices, lights, air, picks, found, moves, inHand, peeks, roofs, corners, box: [x1, y1, x2, y2], high,
    dispose() {
      air.dispose()
      group.traverse(m => m.geometry?.dispose())
      for (const m of picks) m.geometry.dispose()
      for (const m of [shade, foot]) { m.map.dispose(); m.dispose() }
    },
  }
}
