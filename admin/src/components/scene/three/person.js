// How a person in the live restaurant moves (docs/RESTAURANT_SCENE.md 10): what
// makeCast() says they are doing (p.doing, p.path, p.walked) turned into a pose
// of the bones in body.js. Hands and feet are given places and the limbs bend to
// reach them, so a foot on the floor stays where it is while the body passes over
// it or turns, and a hand stays on what it holds (station.js says where that is).
// Every pose is eased into from the last one.

import * as THREE from 'three'
import { through } from '@shared/scene/chores.js'
import { makeBody } from './body.js'

// How they turn: a pull towards where they look, what holds it back, and the quickest, in radians a second.
const [STANDS, WALKS] = [[26, 10, 4.2], [70, 16, 7]]
// A step on the spot: how long it takes, and how far or how much turned a foot may be from where it belongs.
const [STEP, ASIDE, TURNED] = [0.3, 0.09, 0.42]
// A hand on its way to something, in seconds.
const REACHES = 0.4
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const TAU = Math.PI * 2
const SIDES = [['L', 1], ['R', -1]]

// Kept, not made each frame.
const [dir, bend, mid, axis, a1, a2, a3] = Array.from({ length: 7 }, () => V())
const [m, inv] = [new THREE.Matrix4(), new THREE.Matrix4()]
const [q1, q2] = [new THREE.Quaternion(), new THREE.Quaternion()]
const [HINGE, LIMB, OVER] = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)]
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

// Things of their own, which come out of a pocket and go back into it, and the bag they came for.
const THINGS = {
  bag: { at: [0, 0, 0], parts: [[[0.2, 0.25, 0.12], 0xc39a63, 0, 0.125, 0], ...[-1, 1].map(s => [[0.008, 0.06, 0.02], 0xa67f4c, s * 0.035, 0.275, 0]), [[0.078, 0.008, 0.02], 0xa67f4c, 0, 0.3, 0]] },
  phone: { at: [0.026, -0.085, 0.03], way: -0.6, parts: [[[0.01, 0.15, 0.074], 0x15161a], [[0.004, 0.13, 0.064], 0x7fb2d8, 0.006, 0, 0]] },
  card: { at: [0.012, -0.16, 0.01], parts: [[[0.004, 0.086, 0.056], 0x3a6fb5]] },
}
const HANDLE = 0.3 // of a bag, over what it stands on
const POCKET = [-0.185, 0.87, 0.07]
function makeThing({ at, way = 0, parts }, material) {
  const group = new THREE.Group()
  group.position.set(...at)
  group.rotation.x = way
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
const soft = k => k * k * (3 - 2 * k)
const around = a => Math.atan2(Math.sin(a), Math.cos(a))

/** What each thing to do looks like at a moment: hands [x, y, z] from between the feet, the body's lean and turn, the head's, what is held. x is their left. */
const DOING = {
  counter: t => ({ L: [0.2, 1.03, 0.3], R: [-0.2, 1.03, 0.3], lean: 0.06, head: [0.05 + 0.03 * wave(t, 0.7), 0.35 * wave(t, 0.33)] }),
  till: t => ({ L: [0.2, 1.03, 0.32], R: [-0.05 + 0.07 * wave(t, 2.1), 1.17 + 0.05 * wave(t, 3.3), 0.43 + 0.025 * wave(t, 7)], lean: 0.1, head: [0.2 + 0.12 * wave(t, 0.9), 0.12 * wave(t, 0.8)] }),
  order: t => ({ L: [0.2, 0.86, 0.06], R: [-0.2 + 0.04 * wave(t, 2.4), 1.16 + 0.05 * wave(t, 3.1), 0.27 + 0.05 * wave(t, 2.4)], lean: 0.02, head: [-0.12 + 0.1 * wave(t, 1.6), 0.12 * wave(t, 0.9)] }),
  tap: t => { const n = Math.floor(t * 1.5); const k = (t * 1.5) % 1; const [x, y] = [[-0.12, 1.3], [0.05, 1.2], [-0.04, 1.1], [0.08, 1.33], [-0.1, 1.17]][n % 5]; return { L: [0.19, 0.85, 0.04], R: [x, y, 0.36 + 0.07 * Math.max(0, Math.sin(k * Math.PI)) ** 2], lean: 0.05, head: [0.12, -x * 0.5] } },
  pay: (t, u) => ({ L: [0.19, 0.85, 0.04], R: [-0.1, 1.08, 0.42], lean: 0.08, head: [0.3, 0.1], holds: u < 0.85 ? 'card' : null }),
  take: () => ({ L: [0.19, 0.86, 0.04], R: [-0.14, 1.08, 0.36], lean: 0.06, head: [0.3, -0.05] }),
  hold: () => ({ L: [0.2, 1.02, 0.3], R: [-0.2, 1.02, 0.3], lean: -0.02, head: [0.08, 0] }),
  phone: t => ({ L: [0.19, 0.87, 0.05], R: [-0.1, 1.2 + 0.006 * wave(t, 6), 0.26], lean: 0.02, head: [0.42 + 0.04 * wave(t, 0.8), 0.1 + 0.04 * wave(t, 0.5)], holds: 'phone' }),
  hips: t => ({ L: [0.225, 1.035, 0.06], R: [-0.19, 0.86, 0.04], elbows: 1, lean: -0.02, head: [0, 0.5 * wave(t, 0.45)] }),
  look: t => ({ L: [0.19, 0.86, 0.03], R: [-0.19, 0.86, 0.03], lean: 0, head: [-0.16 + 0.12 * wave(t, 0.5), 0.55 * wave(t, 0.37)], turn: 0.1 * wave(t, 0.37) }),
  arms: t => ({ L: [-0.09, 1.19, 0.265], R: [0.09, 1.14, 0.29], elbows: 0.7, lean: -0.03, head: [0.02, 0.35 * wave(t, 0.4)] }),
  rest: t => ({ L: [0.05, 0.93, 0.2], R: [-0.05, 0.95, 0.2], lean: 0, head: [0, 0.4 * wave(t, 0.4)] }),
  stand: t => ({ L: [0.2, 0.86, 0.03], R: [-0.2, 0.86, 0.03], lean: 0, head: [0, 0.25 * wave(t, 0.5)] }),
}

export function makePerson(p, folk, finish) {
  const { mesh, bones, long, at, rest, shoulder, letGo } = makeBody(p, folk, finish)
  const ANKLE = long.ankle
  const lay = Math.atan2(at.shinL[2] - at.thighL[2], at.thighL[1] - at.shinL[1]) // how far ahead a thigh lay when the shape was made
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
    // How fast they turn, whether they walk, how far they bend to reach; of each foot where it stands, as far from them in the picture.
    spin: 0, goes: true, bends: 0, aside: 0, skirt: { L: 0, R: 0 }, stands: { L: null, R: null }, gap: { L: V(), R: V() }, way: { L: 0, R: 0 },
    // Of each hand what it is on, how far on its way, from where, and from its wrist to what it holds.
    on: { L: '', R: '' }, k: { L: 1, R: 1 }, from: { L: V(), R: V() }, off: { L: V(), R: V() },
    has: null, seeks: 0, bag: 0,
  }
  // In a hand's own space: the middle of its palm, and its finger tips.
  const palm = {}
  const tips = {}
  for (const [k, s] of SIDES) {
    const knuckles = bones['grip' + k].position
    palm[k] = knuckles.clone().multiplyScalar(0.9).add(V(-s * 0.022, 0, 0))
    tips[k] = knuckles.clone().multiplyScalar(1 + 0.075 / knuckles.length())
  }
  const bag = new THREE.Group()
  bag.visible = false

  function hold(name) {
    for (const [k, thing] of held) thing.visible = k === name
    if (!name || held.has(name)) return
    const thing = makeThing(THINGS[name], finish.held)
    bones.handR.add(thing)
    held.set(name, thing)
  }

  /** Where each foot is as they stand: it stays where it is until it is too far from where it belongs, then steps there, one after the other. `off`: how much they have yet to turn. */
  function stand(dt, off) {
    const yaw = group.rotation.y
    const will = yaw + Math.max(-0.8, Math.min(0.8, off))
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)]
    const spot = (s, a) => { const [x, z] = [s * long.leg * 0.92 * p.tall, (s > 0 ? 0.035 : -0.015) * p.tall]; return [x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)] }
    let worst = null
    for (const [k, s] of SIDES) {
      if (now.goes || !dt || !now.stands[k]) {
        const { x, y, z } = now.feet[k]
        now.stands[k] = dt ? { at: [(x * cos + z * sin) * p.tall, (z * cos - x * sin) * p.tall], up: y - ANKLE, way: yaw + now.way[k], step: null } : { at: spot(s, will), up: 0, way: will, step: null }
      }
      const f = now.stands[k]
      const to = spot(s, will)
      if (f.step) {
        const step = f.step
        step.t = Math.min(1, step.t + dt / STEP)
        const by = soft(step.t)
        f.at = f.at.map((_, i) => step.at[i] + (to[i] - step.at[i]) * by)
        f.way = step.way + around(will - step.way) * by
        f.up = step.up * (1 - by) + 0.045 * Math.sin(Math.PI * step.t)
        if (step.t === 1) { f.step = null; f.up = 0 }
      } else {
        const wrong = Math.max(Math.hypot(f.at[0] - to[0], f.at[1] - to[1]) / ASIDE, Math.abs(around(will - f.way)) / TURNED, f.up / 0.01)
        if (wrong > 1 && (!worst || wrong > worst.wrong)) worst = { f, wrong, s }
      }
      const [dx, dz] = f.at
      now.feet[k].set((dx * cos - dz * sin) / p.tall, ANKLE + f.up, (dz * cos + dx * sin) / p.tall)
      now.way[k] = around(f.way - yaw)
      now.toes[k] = f.step ? 0.35 * Math.sin(Math.PI * Math.min(1, f.step.t * 1.6)) * (f.step.t < 0.625 ? 1 : 0) : now.toes[k] * (dt ? Math.exp(-12 * dt) : 0)
    }
    const other = SIDES.find(([k]) => now.stands[k].step)
    if (worst && (!other || now.stands[other[0]].step.t > 0.75)) worst.f.step = { t: 0, at: [...worst.f.at], way: worst.f.way, up: worst.f.up }
    return other ? -other[1] : 0
  }

  return {
    group,
    /** The bag they came for, in the picture's own place. */
    bag,
    /**
     * Puts them where makeCast() has them; `dt` seconds since the last time, 0 to be there at once. `has`: what
     * their hands are on: { L, R, lean, head, turn, bagAt }. A hand's { at (in the picture), holds, palm, tip } or { free }.
     */
    pose(q, clock, dt, has = null) {
      group.visible = !q.hidden
      bag.visible = false
      if (q.hidden) return
      const t = clock + beat
      const ease = by => (dt ? 1 - Math.exp(-by * dt) : 1)
      group.position.x = q.pos[0]
      group.position.z = q.pos[1]
      const speed = q.path.length || q.ride?.walks ? q.speed : 0
      const walking = speed > 0.06
      const want = Math.atan2(q.look[0], q.look[1])
      const [pull, brake, most] = walking ? WALKS : STANDS
      if (!dt) { group.rotation.y = want; now.spin = 0 }
      // In small bits, or a slow picture would throw them past it.
      for (let left = dt; left > 1e-6; left -= 0.02) {
        const bit = Math.min(0.02, left)
        now.spin = Math.max(-most, Math.min(most, now.spin + (around(want - group.rotation.y) * pull - now.spin * brake) * bit))
        group.rotation.y += now.spin * bit
      }
      const off = around(want - group.rotation.y)
      now.walk += ((walking ? 1 : 0) - now.walk) * ease(walking ? 9 : 7)
      const as = q.carry ? 'carry' : walking ? null : q.doing
      const u = q.pause > 0 ? q.long - q.pause : 0 // how long they have been at it
      const pose = { ...(q.carry ? DOING.hold : DOING[as] || DOING.stand)(t, u), ...(has?.lean == null ? {} : { lean: has.lean, head: has.head, turn: has.turn }) }
      const laid = {}
      for (const [k] of SIDES) if (has?.[k]?.free) { pose[k] = has[k].free.map(v => v / p.tall); laid[k] = true }
      // What they have of their own comes out of a pocket, and goes back into it before the hand does anything else.
      const owns = pose.holds || null
      now.seeks = owns === now.has ? 0 : now.seeks + dt
      if (owns !== now.has && (!dt || now.seeks > 0.45 || now.hands.R.distanceTo(a1.set(...POCKET)) < 0.06)) { now.has = owns; now.seeks = 0 }
      hold(now.has)
      const pocket = owns !== now.has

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
        if (!walking) continue
        // From where it stood into the walk, and no jump.
        const foot = now.feet[k]
        a1.set(s * (long.leg * 0.86 - 0.022), ANKLE + step[k].y, step[k].z)
        if (!now.goes) now.gap[k].copy(foot).sub(a1)
        now.gap[k].multiplyScalar(1 - ease(8))
        foot.copy(a1).add(now.gap[k])
        now.toes[k] += (step[k].toe - now.toes[k]) * ease(20)
        now.way[k] *= 1 - ease(10)
      }
      const leans = walking ? 0 : stand(dt, off)
      now.goes = walking

      // Hips and trunk: up and down twice a stride, over the foot that is down, and turned against the shoulders.
      const round = phase * TAU
      const shift = Math.sin(t * 0.55) > 0 ? 1 : -1
      const [h, l] = [now.hip, ease(3)]
      // Over the foot that stands while the other one steps.
      const swayed = w * 0.02 * Math.sin(round - 0.6) + (1 - w) * (leans ? leans * 0.03 : 0.02 * shift)
      h.x += (swayed - h.x) * (w > 0.5 ? 1 : leans ? ease(8) : l)
      h.y = -0.004 - 0.03 * w - 0.018 * w * Math.cos(round * 2 - 0.5)
      // Lower while a foot is far out, or the leg would not reach it.
      const legs = long.thigh + long.shin
      const low = walking ? 0 : Math.min(0, ...SIDES.map(([k, s]) => { const f = now.feet[k]; return Math.sqrt(Math.max(0.3, (legs * 0.998) ** 2 - (f.x - s * long.leg) ** 2 - f.z ** 2)) - legs * 0.996 }))
      now.aside += (low - now.aside) * ease(14)
      h.y += now.aside
      const to = (key, value, by = 6) => { now[key] += (value - now[key]) * ease(by) }
      to('lean', (pose.lean || 0) + (walking ? 0.05 + speed * 0.02 : 0))
      // Turning, the head goes first and the chest after it.
      to('turn', (pose.turn || 0) + Math.max(-0.35, Math.min(0.35, off * 0.3)))
      to('nod', walking && as !== 'carry' ? 0.02 : pose.head[0], 5)
      to('look', (walking && as !== 'carry' ? 0 : pose.head[1]) + Math.max(-0.6, Math.min(0.6, off * 0.5)), 5)
      to('elbows', pose.elbows || 0)
      const swing = w * Math.min(1, speed / 1.2)
      const lean = now.lean + now.bends
      bones.pelvis.position.set(h.x, at.pelvis[1] + hipUp + h.y, at.pelvis[2] + lean * -0.12)
      bones.pelvis.quaternion.setFromEuler(e.set(lean * 0.25, 0.1 * swing * Math.sin(round), -0.035 * w * Math.sin(round - 0.6) - (1 - w) * h.x * 1.6))
      const breath = 0.008 * Math.sin(t * 1.7)
      bones.spine.quaternion.setFromEuler(e.set(lean * 0.4 + breath, now.turn * 0.5 - 0.1 * swing * Math.sin(round), (1 - w) * h.x * 1.3))
      bones.chest.quaternion.setFromEuler(e.set(lean * 0.45 - breath, now.turn * 0.5 - 0.11 * swing * Math.sin(round), 0.03 * w * Math.sin(round - 0.6)))
      bones.head.quaternion.setFromEuler(e.set(now.nod - lean * 0.9, now.look - now.turn + 0.1 * swing * Math.sin(round), 0))

      // They blink, and move their lips when they order.
      const blink = t % (2.7 + (beat % 1) * 2.4)
      bones.lids.quaternion.setFromAxisAngle(HINGE, blink < 0.16 ? 0.42 * Math.sin(blink / 0.16 * Math.PI) : 0)
      now.says += ((as === 'order' ? 1 : 0) - now.says) * ease(5)
      bones.jaw.quaternion.setFromAxisAngle(HINGE, now.says * 0.05 * Math.max(0, wave(t, 9.5) * wave(t, 2.3) + 0.35))

      mesh.updateMatrixWorld(true)
      inv.copy(mesh.matrixWorld).invert()
      const within = (bone, v) => v.applyMatrix4(m.multiplyMatrices(inv, bone.matrixWorld).invert())
      const chest = bones.chest.getWorldQuaternion(new THREE.Quaternion()).premultiply(mesh.getWorldQuaternion(new THREE.Quaternion()).invert())
      let short = has?.L?.at || has?.R?.at ? -1 : 0

      // The bag: on the counter, then in the hand that came for it, back past the counter's edge and down.
      let takes = null
      if (has?.bagAt) {
        now.bag = dt ? Math.min(1, now.bag + dt / 0.25) : 1
        takes = as === 'take' ? { at: a1.copy(has.bagAt).setY(has.bagAt.y + HANDLE).clone(), holds: 'bag', palm: 1 } : null
        if (takes && u > 0.55) {
          const to = through(u - 0.55, [[0, [0, 0]], [0.25, [0.04, 0.17]], [0.5, [0.5, 0.17]], [0.85, [1, 0]]])
          takes.at.lerp(a2.set(-0.24, 0.8, 0.05).applyMatrix4(mesh.matrixWorld), to[0])
          takes.at.y += to[1]
        }
      }

      const swung = {}
      for (const [k, s] of SIDES) {
        const foot = now.feet[k]
        reach(bones['thigh' + k], bones['shin' + k], within(bones.pelvis, a1.copy(foot)).clone(), long.thigh, long.shin, a3.set(s * 0.1, 0, 1).clone(), true)
        // The foot is flat on the floor however the leg stands.
        bones['foot' + k].quaternion.copy(q2.copy(bones.pelvis.quaternion).multiply(bones['thigh' + k].quaternion).multiply(bones['shin' + k].quaternion).invert())
          .multiply(q1.setFromEuler(e.set(now.toes[k], s * 0.12 + now.way[k], 0)))

        a1.set(0, -1, 0).applyQuaternion(bones['thigh' + k].quaternion)
        swung[k] = Math.atan2(a1.z, -a1.y) - lay

        const hand = now.hands[k]
        const f = Math.sin(round + (s > 0 ? Math.PI : 0) + 0.35)
        // What it is on: nothing while it looks for something in a pocket.
        const on = k === 'R' && (pocket || takes) ? (pocket ? null : takes) : has?.[k]?.at ? has[k] : null
        const name = on ? on.holds : ''
        if (name !== now.on[k]) { now.on[k] = name; now.k[k] = 0; now.from[k].copy(hand) }
        now.k[k] = dt ? Math.min(1, now.k[k] + dt / REACHES) : 1

        // Palms down over a counter or a screen, up under a phone: half of the turn in the arm, half at the wrist.
        const flat = on ? on.palm : k === 'R' && now.has === 'phone' ? -0.9 : !now.has && !walking && !pose.elbows && (laid[k] || pose[k][1] > 0.94) ? 1 : 0
        now.flat[k] += (flat - now.flat[k]) * ease(on ? 10 : 6)
        // Round a handle the hand lies across it.
        const bent = on && !on.tip && on.palm > 0.5 ? 0.42 * soft(now.k[k]) : 0
        // A hand on a worktop lies on it, and on a handle it follows that more than the arm does.
        const lies = on ? (on.tip ? 0.3 : 0.6) * (on.palm > 0.5 ? 1 : 0) : Math.max(0, now.flat[k])
        // A hand at work close before the body has its elbow out, or the arm would go through them.
        const near = on || has?.[k]?.free ? soft(Math.max(0, Math.min(1, (0.2 - s * hand.x) / 0.22))) * Math.max(0, Math.min(1, (0.5 - hand.z) / 0.2)) : 0
        const pole = a3.set(s * (0.35 + now.elbows + near), -0.25 - 0.2 * near, now.elbows * 0.9 - 1 + 0.45 * near).normalize().clone()
        const arm = () => {
          const to = within(bones.chest, a1.copy(hand)).clone()
          const lacks = to.distanceTo(bones['upper' + k].position) - (long.upper + long.fore) * 0.985
          reach(bones['upper' + k], bones['fore' + k], to, long.upper, long.fore, pole, false)
          q2.setFromAxisAngle(LIMB, -s * 0.6 * now.flat[k])
          bones['fore' + k].quaternion.multiply(q2)
          const slopes = a1.set(0, -1, 0).applyQuaternion(q1.copy(chest).multiply(bones['upper' + k].quaternion).multiply(bones['fore' + k].quaternion)).y
          bones['hand' + k].quaternion.copy(q2).multiply(q1.setFromAxisAngle(OVER, s * lies * Math.max(0, Math.min(1.1, Math.asin(-Math.max(-1, Math.min(1, slopes))))))).multiply(q1.setFromAxisAngle(HINGE, bent))
          return lacks
        }
        if (on) {
          // The palm goes to the handle, and the wrist to wherever that leaves it.
          const to = a1.copy(on.at).applyMatrix4(inv).clone()
          for (let i = 0; i < 2; i += 1) {
            hand.lerpVectors(now.from[k], a2.copy(to).sub(now.off[k]), soft(now.k[k]))
            short = Math.max(short, arm())
            now.off[k].copy(on.tip ? tips[k] : palm[k]).applyQuaternion(q1.copy(chest).multiply(bones['upper' + k].quaternion).multiply(bones['fore' + k].quaternion).multiply(bones['hand' + k].quaternion))
          }
        } else {
          if (k === 'R' && pocket) a1.set(...POCKET)
          else if (walking && as !== 'carry') a1.set(s * 0.215, 0.885 + 0.05 * Math.abs(f) + (q.bag && k === 'R' ? 0.04 : 0), 0.05 + 0.23 * f * Math.min(1, speed / 1.2) * (q.bag && k === 'R' ? 0.4 : 1))
          else a1.set(...pose[k])
          // A pose is for one build: hands beside the body hang from these shoulders, hands on a counter stay on it.
          const hang = Math.max(0, Math.min(1, (1.02 - a1.y) / 0.12))
          a1.y += hang * (shoulder[1] + hipUp - (SHOULDER[1] - a1.y) * (long.upper + long.fore) / ARM - a1.y)
          if (a1.x * s > 0.1) a1.x += s * (shoulder[0] - SHOULDER[0] + 0.012)
          a1.y += h.y
          hand.lerp(a1, ease(walking ? 14 : 9))
          arm()
        }
        // Fingers: bent a little at rest, round what they hold.
        const holding = on ? !on.tip && now.k[k] > 0.6 : k === 'R' && (now.has || q.bag)
        now.grip[k] += ((holding ? 1 : on?.tip ? -0.3 : 0) - now.grip[k]) * ease(12)
        for (const [b, open, shut] of [['grip', 0.36, 1.25], ['curl', 0.55, 1.35]]) bones[b + k].quaternion.copy(rest[b + k]).multiply(q1.setFromAxisAngle(HINGE, s * (open + (shut - open) * now.grip[k])))
      }
      // An apron hangs a finger's width before the thighs: whichever is further forward pushes it, and it falls back more slowly.
      const ahead = Math.max(swung.L, swung.R)
      for (const [k] of SIDES) {
        const to = Math.max(0, Math.max(swung[k], ahead * 0.6) * 0.85 - 0.03)
        now.skirt[k] = to > now.skirt[k] || !dt ? to : now.skirt[k] + (to - now.skirt[k]) * ease(9)
        bones['skirt' + k].quaternion.setFromAxisAngle(HINGE, -now.skirt[k])
      }
      // Too far for an arm: they bend to it.
      now.bends += (Math.max(0, Math.min(0.32, short ? now.bends + short * 2.2 : 0)) - now.bends) * ease(short ? 12 : 4)

      const lifted = takes && u > 0.55
      if (q.bag || lifted || has?.bagAt) {
        if (!bag.children.length) bag.add(makeThing(THINGS.bag, finish.held))
        bag.visible = true
        bag.scale.setScalar(q.bag ? 1 : soft(now.bag))
        if (q.bag || lifted) {
          // Hanging from the hand, however that is turned.
          bones.handR.updateWorldMatrix(true, false)
          bag.position.copy(palm.R).applyMatrix4(bones.handR.matrixWorld)
          bag.position.y -= HANDLE
        } else bag.position.copy(has.bagAt)
        if (q.bag || lifted) bag.rotation.y = group.rotation.y
      } else now.bag = 0
    },
    dispose() { for (const thing of [...held.values(), bag]) thing.traverse(o => o.geometry?.dispose()); letGo() },
  }
}
