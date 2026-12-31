// Where the picture of the restaurant is seen from (docs/RESTAURANT_SCENE.md 11).
// Two ways to look, one after the other with no jump between them:
//
//   from above   round a spot on the floor: turned, tilted, nearer or further, slid along, straight up and down
//   inside       on foot, or flying: looking round from where you stand and going where you like
//
// Pure arithmetic in the plan's metres, z up. `turn` is where the camera stands
// round what it looks at (0: the plan's bottom), `tilt` how far down it looks.

import { fitView } from './frame.js'

export const HOME = { turn: -Math.PI / 4, tilt: 34 * Math.PI / 180 }
export const FLATTEST = 7 * Math.PI / 180
export const STEEPEST = 88 * Math.PI / 180
const CLOSEST = 16
const [FAR_FOV, NEAR_FOV] = [30, 62].map(d => d * Math.PI / 180) // the lens: from above, and inside
const LOOK = 2.1       // how much closer a named place is seen, at the least
const LOOK_FROM = 11   // and from no further than this, in metres, on a big floor
const EYES = 1.62
const [LOW, HIGH] = [0.25, 14]
const PACE = 2.4       // metres a second on foot
const ON_FOOT = 2.3    // eyes higher than this over the floor fly
const BEYOND = 6       // how far outside the room you may go
const STEP = 0.06      // straight up from above, at a tap: this much of how far off it is
const STEPS = 4        // and so many of them a second while it is held
const RISE = 0.22      // at the most this much of how far off all of the floor is seen from, so the floor stays in the picture

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const ease = (now, want, dt, speed = 7) => { const next = now + (want - now) * (1 - Math.exp(-speed * dt)); return Math.abs(want - next) < 1e-3 ? want : next }
const smooth = t => t * t * (3 - 2 * t)

/** The way the camera looks, and its right and up. */
export function axesOf(turn, tilt) {
  const back = [Math.sin(turn) * Math.cos(tilt), Math.cos(turn) * Math.cos(tilt), Math.sin(tilt)]
  return { back, forward: back.map(v => -v), right: [Math.cos(turn), -Math.sin(turn), 0], up: [-Math.sin(turn) * Math.sin(tilt), -Math.cos(turn) * Math.sin(tilt), Math.cos(tilt)] }
}

/**
 * `room`: { corners, box: [x1, y1, x2, y2] } in metres, with, for a plan of levels, `base` (how high the
 * floor looked at is), `low` and `top` (the lowest and the highest floor) and `ground(x, y, feet)` (ground.js).
 * and `solid` (solid.js), what stops who walks inside.
 * `door`: where you come in, { at: [x, y], up }.
 */
export function makeCamera(room, door = null) {
  let { corners, box, base = 0, low = 0, top = 0, ground = null, solid = null } = room
  let feet = 0 // how high the floor under who walks inside is
  let mid = middle()
  let wide = 1
  const view = { ...HOME, near: 1, look: 0, at: mid, slide: [0, 0], high: 0, inside: 0, eye: [0, 0, EYES] }
  const want = { ...view }
  const going = { on: 0, side: 0, up: 0, fast: false }

  function middle() { return [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, base + 0.6] }
  /** Where a view is from: { eye, about, axes, tan }. */
  function poseOf(v) {
    const axes = axesOf(v.turn, v.tilt)
    const fov = FAR_FOV + (NEAR_FOV - FAR_FOV) * smooth(v.inside)
    const tan = Math.tan(FAR_FOV / 2)
    const fit = fitView(corners, mid, axes, [tan * wide * 0.97, tan * 0.97])
    const dist = fit.dist / (v.near * (1 + (Math.max(LOOK, fit.dist / LOOK_FROM) - 1) * v.look))
    // Close by, the middle of the floor is what was slid to, not what shows all of it.
    const all = (1 - v.look) / Math.max(1, v.near)
    const { right, up, back } = axes
    const about = mid.map((m, i) => m * (1 - v.look) + v.at[i] * v.look + (right[i] * fit.side + up[i] * fit.rise) * all + (i === 2 ? v.high : v.slide[i]))
    const above = about.map((m, i) => m + back[i] * dist)
    const t = smooth(v.inside)
    return { eye: above.map((m, i) => m * (1 - t) + v.eye[i] * t), axes, tan: Math.tan(fov / 2), dist, whole: fit.dist }
  }
  /** The spot of the floor (at height z) seen at [x, y] of the picture, each -1 to 1, up being 1; null in the sky. */
  function floorAt(v, x, y, z = v.inside > 0.5 ? feet : base) {
    const { eye, axes: { forward, right, up }, tan } = poseOf(v)
    const ray = forward.map((f, i) => f + right[i] * x * tan * wide + up[i] * y * tan)
    if (ray[2] > -0.02) return null
    const k = (z - eye[2]) / ray[2]
    return k > 0 && k < 200 ? [eye[0] + ray[0] * k, eye[1] + ray[1] * k] : null
  }
  /** The view never leaves the floor behind. */
  function hold(v) {
    const centre = [0, 1].map(i => mid[i] * (1 - v.look) + v.at[i] * v.look)
    v.slide = [0, 1].map(i => clamp(centre[i] + v.slide[i], box[i] - 1, box[i + 2] + 1) - centre[i])
    if (!v.high) return
    // Down to just over the floor at the lowest.
    const { eye, whole } = poseOf({ ...v, inside: 0 })
    v.high = clamp(v.high, Math.min(0, Math.max(-whole * RISE, base + LOW - eye[2] + v.high)), whole * RISE)
  }
  const slideBy = (a, b) => { if (!a || !b) return; want.slide = want.slide.map((s, i) => s + a[i] - b[i]); hold(want) }

  /** Never far from the room. */
  const inBox = ([x, y]) => [clamp(x, box[0] - BEYOND, box[2] + BEYOND), clamp(y, box[1] - BEYOND, box[3] + BEYOND)]

  /** Where they would stand after going there: up steps and down them, while they are on foot. */
  function step(x, y, z) {
    const under = ground?.(x, y, feet)
    if (under == null || z - feet > ON_FOOT) return z
    const to = z + under - feet
    feet = under
    return to
  }

  const camera = {
    view, want,
    /** How high the floor someone inside stands on is, in metres. */
    get feet() { return feet },
    get inside() { return want.inside > 0 },
    get pose() { return poseOf(view) },
    /** The shape of the picture: how much wider than tall. */
    shape(ratio) { wide = ratio },
    /** Another floor, or another level of it. */
    setRoom(next, way = null) {
      const was = base
      ;({ corners, box, base = 0, low = 0, top = 0, ground = null, solid = null } = next)
      mid = middle()
      if (way) door = way
      // A named place stays as high over its floor.
      for (const v of [want, view]) { v.at = [v.at[0], v.at[1], v.at[2] + base - was]; hold(v) }
    },

    /** By hand: `side` and `down` in radians, as what is held goes with the finger. */
    turnBy(side, down = 0) {
      const s = want.inside ? -1 : 1
      want.turn += side * s
      want.tilt = want.inside ? clamp(want.tilt - down, -STEEPEST * 0.75, STEEPEST) : clamp(want.tilt + down, FLATTEST, STEEPEST)
      if (want.high) hold(want)
    },
    /** Straight up, or down (below 0), looking the same way: `by` taps of a button. */
    lift(by) {
      if (want.inside) { camera.stand([want.eye[0], want.eye[1], want.eye[2] + by * 0.5]); return }
      want.high += by * STEP * poseOf(want).dist
      hold(want)
    },
    /** `times` closer, keeping what is at [x, y] of the picture where it is. Inside: a step that way. */
    closer(times, x = 0, y = 0) {
      if (want.inside) { const f = axesOf(want.turn, want.tilt).forward; const by = Math.log2(times) * 1.6; camera.stand(want.eye.map((e, i) => e + f[i] * by)); return }
      const before = floorAt(want, x, y)
      want.near = clamp(want.near * times, 0.6, CLOSEST)
      hold(want)
      if (x || y || want.high) slideBy(before, floorAt(want, x, y))
    },
    /** What was at one place of the picture is brought to another. */
    slide(from, to) {
      if (want.inside) { const { right } = axesOf(want.turn, 0); const [a, b] = [(from[0] - to[0]) * 3, (from[1] - to[1]) * 2]; camera.stand([want.eye[0] + right[0] * a, want.eye[1] + right[1] * a, want.eye[2] + b]); return }
      slideBy(floorAt(want, ...from), floorAt(want, ...to))
    },
    /** That spot in the middle, near. */
    goTo(x, y) {
      const spot = floorAt(want, x, y)
      if (!spot) return
      if (want.inside) { const [a, b] = inBox(spot); const z = step(a, b, want.eye[2]); want.eye = [...(solid?.near([a, b], z, feet) || [a, b]), z]; return }
      const now = floorAt(want, 0, 0)
      want.near = clamp(Math.max(want.near * 1.8, 3.2), 1, CLOSEST)
      want.high = 0
      slideBy(spot, now)
      slideBy(spot, floorAt(want, 0, 0))
    },
    /** A named place ([x, y] in metres), or null for the whole floor. */
    lookAt(at) {
      if (at) want.at = [at[0], at[1], base + 0.9]
      if (at && !view.look) view.at = want.at
      Object.assign(want, { look: at ? 1 : 0, near: 1, slide: [0, 0], high: 0, inside: 0, tilt: want.inside ? HOME.tilt : Math.max(want.tilt, HOME.tilt * 0.6) })
    },
    /** As it was when the page opened, the shorter way round. */
    reset() {
      const round = Math.PI * 2
      Object.assign(going, { on: 0, side: 0, up: 0 })
      Object.assign(want, { near: 1, look: 0, slide: [0, 0], high: 0, inside: 0, tilt: HOME.tilt, turn: HOME.turn + Math.round((want.turn - HOME.turn) / round) * round })
    },
    /** Towards there, as far as what is in the way lets them. */
    stand(eye) {
      const to = inBox(eye)
      let [x, y, z] = want.eye
      const flies = Math.abs(eye[2] - z) > 1e-9
      // Not down into a counter, nor up into what hangs.
      if (flies) { const next = clamp(eye[2], low + LOW, top + HIGH); if (!solid || solid.clear([x, y], next, feet) || !solid.clear([x, y], z, feet)) z = next }
      const bits = solid ? solid.bits(Math.hypot(to[0] - x, to[1] - y)) : 1
      const by = [(to[0] - x) / bits, (to[1] - y) / bits]
      for (let i = 0; i < bits; i += 1) {
        const next = solid ? solid.go([x, y], by, z, feet) : to
        if (!flies) z = step(...next, z)
        if (solid && next[0] === x && next[1] === y) break
        ;[x, y] = next
      }
      // Up through a floor, or down through one, they are on another.
      if (flies) feet = ground?.(x, y, z - LOW - 0.45) ?? feet
      want.eye = [x, y, clamp(z, low + LOW, top + HIGH)]
    },
    /** On another level inside, `up` metres high: straight up or down where it has a floor, else at `at`. */
    rise(up, on, at) {
      const [x, y] = on(want.eye[0], want.eye[1], up) === up ? want.eye : at
      feet = up
      want.eye = [...(solid?.near([x, y], up + EYES, up) || [x, y]), up + EYES]
    },
    /** In through the door, or back to seeing it from above. */
    walkIn(on) {
      if (on === camera.inside) return
      Object.assign(going, { on: 0, side: 0, up: 0 })
      if (!on) { Object.assign(want, { inside: 0, tilt: HOME.tilt, high: 0 }); return }
      const from = door?.at || [mid[0], box[3]]
      feet = door?.up ?? base
      const to = [from[0] - mid[0], from[1] - mid[1]]
      const turn = Math.hypot(...to) > 0.3 ? Math.atan2(to[0], to[1]) : want.turn
      want.eye = [from[0], from[1], feet + EYES]
      if (!view.inside) view.eye = want.eye
      Object.assign(want, { inside: 1, tilt: 0.1, turn: want.turn + Math.atan2(Math.sin(turn - want.turn), Math.cos(turn - want.turn)) })
    },
    /** While a key, a button or the stick is held: { on, side, up } each -1 to 1, and `fast`. From above only `up` counts. */
    go(how) { Object.assign(going, how) },
    /** Brings the view towards where it should be; true while it is on its way. */
    move(dt) {
      const before = JSON.stringify(view)
      if (want.inside && (going.on || going.side || going.up)) {
        const { forward, right } = axesOf(want.turn, 0)
        const by = PACE * (going.fast ? 2.6 : 1) * Math.min(dt, 0.1)
        camera.stand([0, 1, 2].map(i => want.eye[i] + (forward[i] * going.on + right[i] * going.side) * by + (i === 2 ? going.up * by : 0)))
      } else if (going.up) camera.lift(going.up * STEPS * (going.fast ? 2.6 : 1) * Math.min(dt, 0.1))
      for (const k of ['turn', 'tilt']) view[k] = ease(view[k], want[k], dt, want.inside ? 14 : 10)
      for (const k of ['near', 'look', 'high']) view[k] = ease(view[k], want[k], dt)
      view.inside = ease(view.inside, want.inside, dt, 3.5)
      view.at = view.at.map((v, i) => ease(v, want.at[i], dt))
      view.slide = view.slide.map((v, i) => ease(v, want.slide[i], dt, 9))
      view.eye = view.eye.map((v, i) => ease(v, want.eye[i], dt, 9))
      return before !== JSON.stringify(view) || !!(going.up || (want.inside && (going.on || going.side)))
    },
    floorAt: (x, y, z) => floorAt(view, x, y, z),
  }
  return camera
}
