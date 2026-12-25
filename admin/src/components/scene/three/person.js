// A person in the live restaurant: a figure in cloth with moving arms and legs,
// in the colours makeCast() gives them (shared/scene/people.js). Nine shapes
// each, all of one material, so a full queue stays quick to draw.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const SHOES = 0x1c1512
const EYES = 0x17171b
const BAG = 0xcaa06a
const HIP = 0.92
const KNEE = 0.44
const SHOULDER = 1.38
const UPPER = 0.27
const TURN = 9 // radians a second

function part(list) {
  const out = list.map(([g, colour, x = 0, y = 0, z = 0]) => {
    const flat = g.index ? g.toNonIndexed() : g
    if (flat !== g) g.dispose()
    flat.deleteAttribute('uv')
    flat.translate(x, y, z)
    const c = new THREE.Color(colour)
    const n = flat.attributes.position.count
    const colours = new Float32Array(n * 3)
    for (let i = 0; i < n; i += 1) c.toArray(colours, i * 3)
    flat.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return flat
  })
  const joined = mergeGeometries(out)
  for (const g of out) g.dispose()
  return joined
}
const ball = (r, sx = 1, sy = 1, sz = 1, n = 16) => new THREE.SphereGeometry(r, n, Math.round(n * 0.75)).scale(sx, sy, sz)
/** A limb hanging down from where it joins. */
const limb = (r1, r2, long) => [new THREE.CylinderGeometry(r1, r2, long, 10).translate(0, -long / 2, 0), ball(r1, 1, 1, 1, 10), ball(r2, 1, 1, 1, 10).translate(0, -long, 0)]

const TRUNK = new THREE.SplineCurve([[0, 0.85], [0.15, 0.87], [0.165, 0.97], [0.142, 1.1], [0.165, 1.26], [0.182, 1.37], [0.13, 1.45], [0.055, 1.5], [0, 1.5]].map(p => new THREE.Vector2(...p)))
const shade = (colour, by) => new THREE.Color(colour).multiplyScalar(by)

export function makePerson(p, material) {
  const body = []
  body.push([new THREE.LatheGeometry(TRUNK.getPoints(18), 18).scale(1.12, 1, 0.72), p.top])
  if (p.apron) body.push([new THREE.CylinderGeometry(0.163, 0.2, 0.72, 14, 1, true, -0.95, 1.9).scale(1.12, 1, 0.82), shade(p.apron, 0.62), 0, 0.93, 0.005])
  body.push([new THREE.CylinderGeometry(0.046, 0.05, 0.12, 10), p.skin, 0, 1.52, 0.004])
  // The head: face, ears, eyes, hair and a cap.
  const y = 1.665
  body.push([ball(0.1, 0.88, 1.18, 1), p.skin, 0, y, 0.015], [new THREE.ConeGeometry(0.015, 0.036, 6).rotateX(1.2), p.skin, 0, y - 0.005, 0.118])
  for (const s of [-1, 1]) body.push([ball(0.0115, 1, 1, 1, 6), EYES, s * 0.034, y + 0.018, 0.106], [ball(0.02, 0.5, 1, 0.8, 6), p.skin, s * 0.088, y, 0.015])
  body.push([new THREE.SphereGeometry(0.108, 16, 10, 0, Math.PI * 2, 0, 1.75).rotateX(-0.42).scale(0.93, 1.15, 1.02), p.hair, 0, y + 0.018, 0.001])
  if (p.long) body.push([ball(0.1, 0.95, 1.7, 0.55), p.hair, 0, y - 0.08, -0.055])
  if (p.cap) {
    body.push([new THREE.SphereGeometry(0.115, 16, 8, 0, Math.PI * 2, 0, 1.5).scale(0.96, 0.95, 1.04), shade(p.cap, 0.62), 0, y + 0.036, 0.015])
    body.push([new THREE.CylinderGeometry(0.085, 0.085, 0.012, 14, 1, false, -Math.PI / 2, Math.PI), shade(p.cap, 0.45), 0, y + 0.045, 0.1])
  }
  const group = new THREE.Group()
  const add = (parent, geometry, x = 0, yy = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material)
    m.position.set(x, yy, z)
    m.castShadow = true
    m.receiveShadow = true
    parent.add(m)
    return m
  }
  const of = (list, colour) => list.map(g => [g, colour])
  add(group, part(body))
  const legs = [-1, 1].map(s => {
    const thigh = add(group, part(of(limb(0.085, 0.06, HIP - KNEE - 0.04), p.legs)), s * 0.085, HIP, 0)
    const shin = add(thigh, part([...of(limb(0.058, 0.044, KNEE - 0.06), p.legs), [new THREE.BoxGeometry(0.09, 0.08, 0.24), SHOES, 0, -KNEE, 0.045]]), 0, -(HIP - KNEE - 0.04), 0)
    return { thigh, shin }
  })
  const arms = [-1, 1].map(s => {
    const upper = add(group, part(of(limb(0.056, 0.044, UPPER), p.top)), s * 0.2, SHOULDER, 0)
    const lower = add(upper, part([...of(limb(0.04, 0.031, 0.23), p.apron ? p.skin : p.top), [ball(0.04, 0.8, 1.2, 0.9, 10), p.skin, 0, -0.27, 0]]), 0, -UPPER, 0)
    return { upper, lower, s }
  })
  // Not everyone is as tall.
  group.scale.setScalar(p.long ? 0.96 : 1.01)
  let bag = null

  return {
    group,
    /** Puts them where makeCast() has them; `dt` seconds since the last time. */
    pose(q, clock, dt) {
      group.position.set(q.pos[0], 0, q.pos[1])
      const want = Math.atan2(q.look[0], q.look[1])
      const off = Math.atan2(Math.sin(want - group.rotation.y), Math.cos(want - group.rotation.y))
      group.rotation.y += Math.abs(off) < TURN * dt || !dt ? off : Math.sign(off) * TURN * dt
      const walking = q.path.length > 0
      const swing = walking ? Math.sin(q.step * 8) : 0
      const working = q.role === 'cook' && !walking && q.pause > 0
      const serving = q.role === 'till'
      group.position.y = walking ? Math.abs(Math.cos(q.step * 8)) * 0.025 : 0
      legs.forEach(({ thigh, shin }, i) => {
        const s = (i ? 1 : -1) * swing
        thigh.rotation.x = -s * 0.5
        shin.rotation.x = walking ? 0.1 + Math.max(0, -s) * 0.75 : 0
      })
      arms.forEach(({ upper, lower, s }, i) => {
        const w = (i ? 1 : -1) * swing
        const stir = working ? Math.sin(clock * 5 + i * 2.2) * 0.14 : 0
        upper.rotation.set(working || serving ? -0.62 + stir : w * 0.5, 0, s * 0.12)
        lower.rotation.x = working ? -0.95 - stir : serving ? -0.9 : walking ? -0.35 : -0.16
      })
      if (q.bag && !bag) bag = add(arms[1].lower, part([[new THREE.BoxGeometry(0.22, 0.26, 0.13), BAG, 0, -0.42, 0]]))
    },
    dispose() { group.traverse(m => m.geometry?.dispose()) },
  }
}
