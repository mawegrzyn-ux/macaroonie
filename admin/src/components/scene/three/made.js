// A thing made of simple shapes, as shared/scene/made.js has it: a group's own,
// built from a photo. Each solid is placed by its own matrix, stretched with the
// thing when that is given another size.

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { MADE_OF, ROUND, solidsIn } from '@shared/scene/made.js'

const M = 0.001
/** What each is drawn in: a finish of materials.js, and what a colour given to it shows best in. */
const DRAWN = {
  paint: ['satin'], matt: ['matte'], gloss: ['gloss'], wood: ['painted'], steel: ['steel'], metal: ['metal'], iron: ['iron'], glass: ['glass'], tinted: ['jar'],
  marble: ['stuff:marble', 'satin'], blackMarble: ['stuff:blackMarble', 'satin'], terrazzo: ['stuff:terrazzo', 'satin'], concrete: ['stuff:concrete'],
  leather: ['stuff:leather'], linen: ['stuff:linen'], velvet: ['stuff:velvet'], rubber: ['rubber'], mesh: ['wire'], leaf: ['leaf'], food: ['food'], light: ['glow'],
}

function box(s) {
  const [w, h, d] = s.size.map(v => v * M)
  const r = Math.min(s.edge * M, Math.min(w, h, d) * 0.49)
  const g = r > 0.0008 ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d)
  if (s.top === 1) return g
  const p = g.attributes.position
  for (let i = 0; i < p.count; i += 1) { const k = 1 + (s.top - 1) * (p.getY(i) / h + 0.5); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k) }
  if (r <= 0.0008) g.computeVertexNormals()
  return g
}
const SHAPE = {
  box,
  round: s => new THREE.CylinderGeometry(s.top / 2, 0.5, 1, ROUND.round).scale(...s.size.map(v => v * M)),
  ball: s => new THREE.SphereGeometry(0.5, ...ROUND.ball).scale(...s.size.map(v => v * M)),
  turned: s => new THREE.LatheGeometry(s.points.map(([out, up]) => new THREE.Vector2(out * M, up * M)), ROUND.turned),
  cut: s => new THREE.ExtrudeGeometry(new THREE.Shape(s.points.map(([x, y]) => new THREE.Vector2(x * M, y * M))), { depth: s.size[2] * M, bevelEnabled: false, steps: 1 }).translate(0, 0, -s.size[2] * M / 2),
  pipe: s => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(s.points.map(p => new THREE.Vector3(...p.map(v => v * M))), false, 'centripetal'), ROUND.pipe[1] * (s.points.length - 1), Math.max(0.0005, s.size[0] * M / 2), ROUND.pipe[0]),
}

export function made(t) {
  const { made: thing } = t.o
  const [w, h, d] = thing.size.map(v => v * M)
  const size = new THREE.Matrix4().makeTranslation(0, t.z1, 0).multiply(new THREE.Matrix4().makeScale(t.W / w, t.H / h, t.D / d))
  const looks = thing.parts.map((p, i) => t.look('p' + i, [DRAWN[p.of][0], MADE_OF[p.of].plain ? undefined : p.colour], DRAWN[p.of][1] || DRAWN[p.of][0]))
  for (const s of solidsIn(thing)) {
    const m = t.mesh(SHAPE[s.kind](s), ...looks[s.part], 0, 0, 0)
    const line = s.kind === 'pipe'
    m.matrix.compose(new THREE.Vector3(...(line ? [0, 0, 0] : s.at.map(v => v * M))), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(line ? [0, 0, 0] : s.turn.map(v => v * Math.PI / 180)))), new THREE.Vector3(1, 1, 1)).premultiply(size)
    m.matrixAutoUpdate = false
  }
}
