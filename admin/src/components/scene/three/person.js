// How a person in the live restaurant moves (docs/RESTAURANT_SCENE.md 10): what
// makeCast() says they are doing (p.doing, p.path, p.walked) turned into a pose
// of the bones in body.js. Hands and feet are given places and the limbs bend to
// reach them, so a foot on the floor stays where it is while the body passes over
// it. Every pose is eased into from the last one.

import * as THREE from 'three'
import { makeBody } from './body.js'

const TURN = 7 // radians a second
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const TAU = Math.PI * 2
const SIDES = [['L', 1], ['R', -1]]

// Kept, not made each frame.
const [dir, bend, mid, axis, a1, a2, a3] = Array.from({ length: 7 }, () => V())
const [m, inv] = [new THREE.Matrix4(), new THREE.Matrix4()]
const [q1, q2] = [new THREE.Quaternion(), new THREE.Quaternion()]
const [HINGE, LIMB] = [V(1, 0, 0), V(0, 1, 0)]
// The person the poses below were drawn for: where their shoulder is and how long their arm.
const [SHOULDER, ARM] = [[0.172, 1.385], 0.515]
const e = new THREE.Euler()

/** Turns a limb of two bones so that it ends at `to` (both in its parent's space), bending towards `pole`. */
function reach(upper, lower, to, long1, long2, pole, knee) {
  dir.copy(to).sub(upper.position)
  const far = Math.min(dir.length(), (long1 + long2) * 0.999)
  dir.normalize()
  bend.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize()
  const along = (long1 * long1 - long2 * long2 + far * far) / (2 * far)
  const out = Math.sqrt(Math.max(0, long1 * long1 - along * along))
  mid.copy(dir).multiplyScalar(along).addScaledVector(bend, out)
  axis.crossVectors(dir, bend).multiplyScalar(knee ? -1 : 1).normalize()
  a2.copy(mid).normalize().negate()
  a3.crossVectors(axis, a2)
  upper.quaternion.setFromRotationMatrix(m.makeBasis(axis, a2, a3))
  a2.copy(dir).multiplyScalar(far).sub(mid).normalize().negate()
  a3.crossVectors(axis, a2)
  lower.quaternion.setFromRotationMatrix(m.makeBasis(axis, a2, a3)).premultiply(q1.copy(upper.quaternion).invert())
}

// Things held, each drawn only while it is.
const THINGS = {
  bag: { hand: 'R', at: [0, -0.24, 0.0], parts: [[[0.2, 0.25, 0.12], 0xc39a63], [[0.07, 0.05, 0.008], 0xa67f4c, 0, 0.145, 0]] },
  phone: { hand: 'R', at: [0.026, -0.085, 0.03], parts: [[[0.01, 0.15, 0.074], 0x15161a], [[0.004, 0.13, 0.064], 0x7fb2d8, 0.006, 0, 0]] },
  card: { hand: 'R', at: [0, -0.15, 0.01], parts: [[[0.004, 0.056, 0.086], 0x3a6fb5]] },
  box: { hand: null, at: [0, 1.1, 0.33], parts: [[[0.2, 0.07, 0.15], 0xd9b27a], [[0.205, 0.012, 0.155], 0xb88f58, 0, 0.038, 0]] },
  knife: { hand: 'R', at: [0, -0.1, 0.006], parts: [[[0.022, 0.1, 0.026], 0x1c1c20], [[0.004, 0.17, 0.04], 0xcfd3d8, 0, -0.13, -0.004]] },
  // `tip`: how far it points down from the arm.
  ladle: { hand: 'R', at: [0, -0.1, 0.006], tip: 1.3, parts: [[[0.012, 0.3, 0.012], 0xb9bcc0, 0, -0.08, 0], [[0.02, 0.1, 0.02], 0x9a6a3c, 0, 0.05, 0], [[0.075, 0.03, 0.085], 0xc9ccd0, 0, -0.235, 0.02]] },
  spoon: { hand: 'R', at: [0, -0.1, 0.006], tip: 1, parts: [[[0.014, 0.28, 0.014], 0xb98a5a, 0, -0.07, 0], [[0.05, 0.07, 0.012], 0xb98a5a, 0, -0.23, 0]] },
  basket: { hand: 'R', at: [0, -0.1, 0.004], parts: [[[0.018, 0.24, 0.018], 0x2a2a2e, 0, -0.06, 0], [[0.13, 0.17, 0.07], 0xb9bcc0, 0, -0.26, -0.02], [[0.11, 0.15, 0.03], 0xe0b04c, 0, -0.26, 0.022]] },
}
function makeThing({ at, parts, tip = 0 }, material) {
  const group = new THREE.Group()
  group.position.set(...at)
  group.rotation.x = tip
  for (const [size, colour, x = 0, y = 0, z = 0] of parts) {
    const g = new THREE.BoxGeometry(...size).translate(x, y, z)
    const c = new THREE.Color(colour)
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3))
    const mesh = new THREE.Mesh(g, material)
    mesh.castShadow = true
    group.add(mesh)
  }
  return group
}

const wave = (t, speed, off = 0) => Math.sin(t * speed + off)

/** What each thing to do looks like at a moment: hands [x, y, z] from between the feet, the body's lean and turn, the head's, what is held. x is their left. */
const DOING = {
  counter: t => ({ L: [0.2, 1.03, 0.3], R: [-0.2, 1.03, 0.3], lean: 0.06, head: [0.05 + 0.03 * wave(t, 0.7), 0.35 * wave(t, 0.33)] }),
  till: t => ({ L: [0.2, 1.03, 0.32], R: [-0.05 + 0.07 * wave(t, 2.1), 1.17 + 0.05 * wave(t, 3.3), 0.43 + 0.025 * wave(t, 7)], lean: 0.1, head: [0.2 + 0.12 * wave(t, 0.9), 0.12 * wave(t, 0.8)] }),
  order: t => ({ L: [0.2, 0.86, 0.06], R: [-0.2 + 0.04 * wave(t, 2.4), 1.16 + 0.05 * wave(t, 3.1), 0.27 + 0.05 * wave(t, 2.4)], lean: 0.02, head: [-0.12 + 0.1 * wave(t, 1.6), 0.12 * wave(t, 0.9)] }),
  tap: t => { const n = Math.floor(t * 1.5); const k = (t * 1.5) % 1; const [x, y] = [[-0.12, 1.3], [0.05, 1.2], [-0.04, 1.1], [0.08, 1.33], [-0.1, 1.17]][n % 5]; return { L: [0.19, 0.85, 0.04], R: [x, y, 0.36 + 0.07 * Math.max(0, Math.sin(k * Math.PI)) ** 2], lean: 0.05, head: [0.12, -x * 0.5] } },
  pay: t => ({ L: [0.19, 0.85, 0.04], R: [-0.1, 1.08, 0.42 + 0.02 * wave(t, 5)], lean: 0.08, head: [0.3, 0.1], holds: 'card' }),
  take: t => ({ L: [0.14, 1.08, 0.36], R: [-0.14, 1.08, 0.36 + 0.02 * wave(t, 3)], lean: 0.1, head: [0.25, 0], holds: 'box' }),
  carry: () => ({ L: [0.13, 1.08, 0.3], R: [-0.13, 1.08, 0.3], lean: -0.02, head: [0.08, 0], holds: 'box' }),
  phone: t => ({ L: [0.19, 0.87, 0.05], R: [-0.1, 1.2 + 0.006 * wave(t, 6), 0.26], lean: 0.02, head: [0.42 + 0.04 * wave(t, 0.8), 0.1 + 0.04 * wave(t, 0.5)], holds: 'phone' }),
  hips: t => ({ L: [0.225, 1.035, 0.06], R: [-0.19, 0.86, 0.04], elbows: 1, lean: -0.02, head: [0, 0.5 * wave(t, 0.45)] }),
  look: t => ({ L: [0.19, 0.86, 0.03], R: [-0.19, 0.86, 0.03], lean: 0, head: [-0.16 + 0.12 * wave(t, 0.5), 0.55 * wave(t, 0.37)], turn: 0.1 * wave(t, 0.37) }),
  arms: t => ({ L: [-0.09, 1.19, 0.265], R: [0.09, 1.14, 0.29], elbows: 0.7, lean: -0.03, head: [0.02, 0.35 * wave(t, 0.4)] }),
  rest: t => ({ L: [0.05, 0.93, 0.2], R: [-0.05, 0.95, 0.2], lean: 0, head: [0, 0.4 * wave(t, 0.4)] }),
  fry: t => { const up = 0.5 + 0.5 * wave(t, 0.9); return { L: [0.2, 1.02, 0.28], R: [-0.12 + 0.02 * wave(t, 11) * up, 1.03 + 0.1 * up + 0.015 * wave(t, 11) * up, 0.34], lean: 0.12, head: [0.42, -0.1], holds: 'basket' } },
  stir: t => ({ L: [0.17, 0.98 + 0.01 * wave(t, 1.1), 0.33], R: [-0.07 + 0.055 * wave(t, 4.2), 1.16 + 0.012 * wave(t, 8.4), 0.38 + 0.05 * Math.cos(t * 4.2)], lean: 0.14, head: [0.46, 0.08 * wave(t, 0.6)], holds: 'spoon' }),
  // One hand rocks the wok, the other turns what is in it over.
  toss: t => { const up = Math.max(0, wave(t, 5.2)); return { L: [0.1, 1.0 + 0.05 * up, 0.33 - 0.05 * wave(t, 5.2, 0.8)], R: [-0.13 + 0.05 * wave(t, 2.6), 1.17 + 0.04 * wave(t, 5.2, 1.4), 0.31 + 0.05 * wave(t, 5.2, 0.4)], lean: 0.15, head: [0.45, 0], turn: 0.05 * wave(t, 2.6), holds: 'ladle' } },
  chop: t => ({ L: [0.13, 1.0, 0.36 + 0.03 * wave(t, 0.8)], R: [-0.05, 1.05 + 0.035 * Math.abs(wave(t, 7)), 0.33 + 0.03 * wave(t, 0.8)], lean: 0.17, head: [0.5, 0], holds: 'knife' }),
  pack: t => ({ L: [0.15 + 0.05 * wave(t, 1.7), 1.04 + 0.05 * Math.abs(wave(t, 1.7)), 0.36], R: [-0.13 + 0.08 * wave(t, 2.3, 1), 1.05 + 0.07 * Math.abs(wave(t, 2.3, 1)), 0.36 + 0.05 * wave(t, 1.3)], lean: 0.13, head: [0.42, 0.15 * wave(t, 1.1)], turn: 0.12 * wave(t, 0.85) }),
  wash: t => ({ L: [0.09 + 0.04 * wave(t, 4), 0.95, 0.36], R: [-0.09 + 0.04 * wave(t, 4, 2), 0.95, 0.36 + 0.03 * wave(t, 4)], lean: 0.18, head: [0.48, 0] }),
  stand: t => ({ L: [0.2, 0.86, 0.03], R: [-0.2, 0.86, 0.03], lean: 0, head: [0, 0.25 * wave(t, 0.5)] }),
}

export function makePerson(p, folk, finish) {
  const { mesh, bones, long, at, rest, shoulder, letGo } = makeBody(p, folk, finish)
  const ANKLE = long.ankle
  // Standing, the legs are all but straight.
  const hipUp = ANKLE + (long.thigh + long.shin) * 0.996 - at.thighL[1]
  const group = new THREE.Group()
  group.add(mesh)
  group.scale.setScalar(p.tall)
  const held = new Map()
  const beat = p.beat || 0
  // As they are now: eased towards what they are doing.
  const now = {
    hands: { L: V(0.2, 0.86, 0.03), R: V(-0.2, 0.86, 0.03) }, feet: { L: V(long.leg, ANKLE, 0), R: V(-long.leg, ANKLE, 0) }, toes: { L: 0, R: 0 },
    hip: V(0, 0, 0), lean: 0, twist: 0, turn: 0, roll: 0, nod: 0, look: 0, elbows: 0, walk: 0, grip: { L: 0, R: 0 }, flat: { L: 0, R: 0 }, says: 0,
  }

  function hold(name) {
    for (const [k, thing] of held) thing.visible = k === name
    if (!name || held.has(name)) return
    const thing = makeThing(THINGS[name], finish.held)
    const { hand } = THINGS[name]
    ;(hand ? bones['hand' + hand] : bones.root).add(thing)
    held.set(name, thing)
  }

  return {
    group,
    /** Puts them where makeCast() has them; `dt` seconds since the last time, 0 to be there at once. */
    pose(q, clock, dt) {
      group.visible = !q.hidden
      if (q.hidden) return
      const t = clock + beat
      const ease = by => (dt ? 1 - Math.exp(-by * dt) : 1)
      group.position.set(q.pos[0], 0, q.pos[1])
      const want = Math.atan2(q.look[0], q.look[1])
      const off = Math.atan2(Math.sin(want - group.rotation.y), Math.cos(want - group.rotation.y))
      const spin = Math.abs(off) < TURN * dt || !dt ? off : Math.sign(off) * TURN * dt
      group.rotation.y += Math.abs(off) < 0.6 && dt ? off * ease(8) : spin
      const speed = q.path.length || q.ride?.walks ? q.speed : 0
      const walking = speed > 0.06
      now.walk += ((walking ? 1 : 0) - now.walk) * ease(walking ? 9 : 7)
      const as = q.carry ? 'carry' : walking ? null : q.doing
      const pose = (DOING[as] || DOING.stand)(t)
      hold(pose.holds || (q.bag ? 'bag' : null))

      // One stride is two steps, longer when they are quicker. While a foot is down it goes back as fast as the body goes on.
      const stride = (0.5 + 0.62 * Math.min(1.7, Math.max(speed, 0.35))) / p.tall
      const phase = ((q.walked || 0) / p.tall / stride + beat) % 1
      const DOWN = 0.6
      const w = now.walk
      const step = {}
      for (const [k, s] of SIDES) {
        const f = (phase + (s > 0 ? 0 : 0.5)) % 1
        const half = stride * DOWN / 2
        let [z, y, toe] = [0, 0, 0]
        if (f < DOWN) {
          z = half - (f / DOWN) * 2 * half
          // The heel comes down first, and lifts before the foot leaves.
          toe = f < 0.08 ? -0.32 * (1 - f / 0.08) : f > 0.42 ? ((f - 0.42) / 0.18) ** 1.5 * 0.55 : 0
        } else {
          const g = (f - DOWN) / (1 - DOWN)
          z = -half + 2 * half * (g * g * (3 - 2 * g))
          y = 0.1 * Math.sin(Math.PI * g) * (1 - 0.35 * g) * Math.min(1, speed + 0.3)
          toe = 0.55 * (1 - g) ** 1.6 - 0.32 * g ** 3
        }
        step[k] = { z, y: y + (toe > 0 ? Math.sin(toe) * 0.1 : -Math.sin(toe) * 0.045), toe }
        // Standing still the feet are a little apart, never quite level.
        const rest = s > 0 ? 0.035 : -0.015
        const foot = now.feet[k]
        const x = s * long.leg * (0.86 + 0.06 * (1 - w)) - s * 0.022 * w
        a1.set(x, ANKLE + step[k].y * w, step[k].z * w + rest * (1 - w))
        foot.lerp(a1, w > 0.5 ? 1 : ease(12))
        now.toes[k] += (step[k].toe * w - now.toes[k]) * (w > 0.5 ? 1 : ease(12))
      }

      // Hips and trunk: up and down twice a stride, over the foot that is down, and turned against the shoulders.
      const round = phase * TAU
      const shift = Math.sin(t * 0.55) > 0 ? 1 : -1
      const [h, l] = [now.hip, ease(3)]
      const swayed = w * 0.02 * Math.sin(round - 0.6) + (1 - w) * 0.02 * shift
      h.x += (swayed - h.x) * (w > 0.5 ? 1 : l)
      h.y = -0.012 - 0.022 * w - 0.018 * w * Math.cos(round * 2 - 0.5) - (1 - w) * 0.004
      const to = (key, value, by = 6) => { now[key] += (value - now[key]) * ease(by) }
      to('lean', (pose.lean || 0) + (walking ? 0.05 + speed * 0.02 : 0))
      to('turn', pose.turn || 0)
      to('nod', walking && as !== 'carry' ? 0.02 : pose.head[0], 5)
      // Turning, the head goes first.
      to('look', (walking && as !== 'carry' ? 0 : pose.head[1]) + Math.max(-0.6, Math.min(0.6, off * 0.5)), 5)
      to('elbows', pose.elbows || 0)
      const swing = w * Math.min(1, speed / 1.2)
      bones.pelvis.position.set(h.x, at.pelvis[1] + hipUp + h.y, at.pelvis[2] + now.lean * -0.12)
      bones.pelvis.quaternion.setFromEuler(e.set(now.lean * 0.25, 0.1 * swing * Math.sin(round), -0.035 * w * Math.sin(round - 0.6) - (1 - w) * h.x * 1.6))
      const breath = 0.008 * Math.sin(t * 1.7)
      bones.spine.quaternion.setFromEuler(e.set(now.lean * 0.4 + breath, now.turn * 0.5 - 0.1 * swing * Math.sin(round), (1 - w) * h.x * 1.3))
      bones.chest.quaternion.setFromEuler(e.set(now.lean * 0.45 - breath, now.turn * 0.5 - 0.11 * swing * Math.sin(round), 0.03 * w * Math.sin(round - 0.6)))
      bones.head.quaternion.setFromEuler(e.set(now.nod - now.lean * 0.9, now.look - now.turn + 0.1 * swing * Math.sin(round), 0))

      // They blink, and move their lips when they order.
      const blink = t % (2.7 + (beat % 1) * 2.4)
      bones.lids.quaternion.setFromAxisAngle(HINGE, blink < 0.16 ? 0.42 * Math.sin(blink / 0.16 * Math.PI) : 0)
      now.says += ((as === 'order' ? 1 : 0) - now.says) * ease(5)
      bones.jaw.quaternion.setFromAxisAngle(HINGE, now.says * 0.05 * Math.max(0, wave(t, 9.5) * wave(t, 2.3) + 0.35))

      mesh.updateMatrixWorld(true)
      inv.copy(mesh.matrixWorld).invert()
      const within = (bone, v) => v.applyMatrix4(m.multiplyMatrices(inv, bone.matrixWorld).invert())

      for (const [k, s] of SIDES) {
        const foot = now.feet[k]
        reach(bones['thigh' + k], bones['shin' + k], within(bones.pelvis, a1.copy(foot)).clone(), long.thigh, long.shin, a3.set(s * 0.1, 0, 1).clone(), true)
        // The foot is flat on the floor however the leg stands.
        bones['foot' + k].quaternion.copy(q2.copy(bones.pelvis.quaternion).multiply(bones['thigh' + k].quaternion).multiply(bones['shin' + k].quaternion).invert())
          .multiply(q1.setFromEuler(e.set(now.toes[k], s * 0.12, 0)))

        const hand = now.hands[k]
        const f = Math.sin(round + (s > 0 ? Math.PI : 0) + 0.35)
        if (walking && as !== 'carry') a1.set(s * 0.215, 0.885 + 0.05 * Math.abs(f) + (q.bag && k === 'R' ? 0.04 : 0), 0.05 + 0.23 * f * Math.min(1, speed / 1.2) * (q.bag && k === 'R' ? 0.4 : 1))
        else a1.set(...pose[k])
        // A pose is for one build: hands beside the body hang from these shoulders, hands on a counter stay on it.
        const hang = Math.max(0, Math.min(1, (1.02 - a1.y) / 0.12))
        a1.y += hang * (shoulder[1] + hipUp - (SHOULDER[1] - a1.y) * (long.upper + long.fore) / ARM - a1.y)
        if (a1.x * s > 0.1) a1.x += s * (shoulder[0] - SHOULDER[0] + 0.012)
        a1.y += h.y
        hand.lerp(a1, ease(walking ? 14 : 9))
        const pole = a3.set(s * (0.35 + now.elbows), -0.25, now.elbows * 0.9 - 1).normalize().clone()
        reach(bones['upper' + k], bones['fore' + k], within(bones.chest, a1.copy(hand)).clone(), long.upper, long.fore, pole, false)
        // Palms down over a counter or a screen: half of the turn in the arm, half at the wrist.
        const flat = !pose.holds && !walking && !pose.elbows && pose[k][1] > 0.94 ? 1 : 0
        now.flat[k] += (flat - now.flat[k]) * ease(6)
        q2.setFromAxisAngle(LIMB, -s * 0.6 * now.flat[k])
        bones['fore' + k].quaternion.multiply(q2)
        bones['hand' + k].quaternion.copy(q2)
        // Fingers: bent a little at rest, round what they hold.
        const holding = pose.holds ? (THINGS[pose.holds].hand || k) === k : q.bag && k === 'R'
        now.grip[k] += ((holding ? 1 : 0) - now.grip[k]) * ease(9)
        for (const [b, open, shut] of [['grip', 0.36, 1.25], ['curl', 0.55, 1.35]]) bones[b + k].quaternion.copy(rest[b + k]).multiply(q1.setFromAxisAngle(HINGE, s * (open + (shut - open) * now.grip[k])))
      }
    },
    dispose() { for (const thing of held.values()) thing.traverse(o => o.geometry?.dispose()); letGo() },
  }
}
