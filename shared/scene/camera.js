// Where the picture of the restaurant is seen from (docs/RESTAURANT_SCENE.md 11).
// Two ways to look, one after the other with no jump between them:
//
//   from above   round a spot on the floor: turned, tilted, nearer or further, slid along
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
const BEYOND = 6       // how far outside the room you may go

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const ease = (now, want, dt, speed = 7) => { const next = now + (want - now) * (1 - Math.exp(-speed * dt)); return Math.abs(want - next) < 1e-3 ? want : next }
const smooth = t => t * t * (3 - 2 * t)

/** The way the camera looks, and its right and up. */
export function axesOf(turn, tilt) {
  const back = [Math.sin(turn) * Math.cos(tilt), Math.cos(turn) * Math.cos(tilt), Math.sin(tilt)]
  return { back, forward: back.map(v => -v), right: [Math.cos(turn), -Math.sin(turn), 0], up: [-Math.sin(turn) * Math.sin(tilt), -Math.cos(turn) * Math.sin(tilt), Math.cos(tilt)] }
}

/** `room`: { corners, box: [x1, y1, x2, y2] } in metres; `door`: where you come in. */
export function makeCamera(room, door = null) {
  let { corners, box } = room
  let mid = middle()
  let wide = 1
  const view = { ...HOME, near: 1, look: 0, at: mid, slide: [0, 0], inside: 0, eye: [0, 0, EYES] }
  const want = { ...view }
  const going = { on: 0, side: 0, up: 0, fast: false }

  function middle() { return [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, 0.6] }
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
    const about = mid.map((m, i) => m * (1 - v.look) + v.at[i] * v.look + (right[i] * fit.side + up[i] * fit.rise) * all + (v.slide[i] || 0))
    const above = about.map((m, i) => m + back[i] * dist)
    const t = smooth(v.inside)
    return { eye: above.map((m, i) => m * (1 - t) + v.eye[i] * t), axes, tan: Math.tan(fov / 2), dist }
  }
  /** The spot of the floor (at height z) seen at [x, y] of the picture, each -1 to 1, up being 1; null in the sky. */
  function floorAt(v, x, y, z = 0) {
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
  }
  const slideBy = (a, b) => { if (!a || !b) return; want.slide = want.slide.map((s, i) => s + a[i] - b[i]); hold(want) }

  const camera = {
    view, want,
    get inside() { return want.inside > 0 },
    get pose() { return poseOf(view) },
    /** The shape of the picture: how much wider than tall. */
    shape(ratio) { wide = ratio },
    /** Another floor (the store designer). */
    setRoom(next) { ({ corners, box } = next); mid = middle(); hold(want); hold(view) },

    /** By hand: `side` and `down` in radians, as what is held goes with the finger. */
    turnBy(side, down = 0) {
      const s = want.inside ? -1 : 1
      want.turn += side * s
      want.tilt = want.inside ? clamp(want.tilt - down, -STEEPEST * 0.75, STEEPEST) : clamp(want.tilt + down, FLATTEST, STEEPEST)
    },
    /** `times` closer, keeping what is at [x, y] of the picture where it is. Inside: a step that way. */
    closer(times, x = 0, y = 0) {
      if (want.inside) { const f = axesOf(want.turn, want.tilt).forward; const by = Math.log2(times) * 1.6; camera.stand(want.eye.map((e, i) => e + f[i] * by)); return }
      const before = floorAt(want, x, y)
      want.near = clamp(want.near * times, 0.6, CLOSEST)
      if (x || y) slideBy(before, floorAt(want, x, y))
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
      if (want.inside) { camera.stand([...spot, want.eye[2]]); return }
      const now = floorAt(want, 0, 0)
      want.near = clamp(Math.max(want.near * 1.8, 3.2), 1, CLOSEST)
      slideBy(spot, now)
      slideBy(spot, floorAt(want, 0, 0))
    },
    /** A named place ([x, y] in metres), or null for the whole floor. */
    lookAt(at) {
      if (at) want.at = [at[0], at[1], 0.9]
      if (at && !view.look) view.at = want.at
      Object.assign(want, { look: at ? 1 : 0, near: 1, slide: [0, 0], inside: 0, tilt: want.inside ? HOME.tilt : Math.max(want.tilt, HOME.tilt * 0.6) })
    },
    /** As it was when the page opened, the shorter way round. */
    reset() {
      const round = Math.PI * 2
      Object.assign(want, { near: 1, look: 0, slide: [0, 0], inside: 0, tilt: HOME.tilt, turn: HOME.turn + Math.round((want.turn - HOME.turn) / round) * round })
    },
    stand(eye) { want.eye = [clamp(eye[0], box[0] - BEYOND, box[2] + BEYOND), clamp(eye[1], box[1] - BEYOND, box[3] + BEYOND), clamp(eye[2], LOW, HIGH)] },
    /** In through the door, or back to seeing it from above. */
    walkIn(on) {
      if (on === camera.inside) return
      Object.assign(going, { on: 0, side: 0, up: 0 })
      if (!on) { Object.assign(want, { inside: 0, tilt: HOME.tilt }); return }
      const from = door || [mid[0], box[3]]
      const to = [from[0] - mid[0], from[1] - mid[1]]
      const turn = Math.hypot(...to) > 0.3 ? Math.atan2(to[0], to[1]) : want.turn
      want.eye = [from[0], from[1], EYES]
      if (!view.inside) view.eye = want.eye
      Object.assign(want, { inside: 1, tilt: 0.1, turn: want.turn + Math.atan2(Math.sin(turn - want.turn), Math.cos(turn - want.turn)) })
    },
    /** While a key or the stick is held: { on, side, up } each -1 to 1, and `fast`. */
    go(how) { Object.assign(going, how) },
    /** Brings the view towards where it should be; true while it is on its way. */
    move(dt) {
      const before = JSON.stringify(view)
      if (want.inside && (going.on || going.side || going.up)) {
        const { forward, right } = axesOf(want.turn, 0)
        const by = PACE * (going.fast ? 2.6 : 1) * Math.min(dt, 0.1)
        camera.stand([0, 1, 2].map(i => want.eye[i] + (forward[i] * going.on + right[i] * going.side) * by + (i === 2 ? going.up * by : 0)))
      }
      for (const k of ['turn', 'tilt']) view[k] = ease(view[k], want[k], dt, want.inside ? 14 : 10)
      for (const k of ['near', 'look']) view[k] = ease(view[k], want[k], dt)
      view.inside = ease(view.inside, want.inside, dt, 3.5)
      view.at = view.at.map((v, i) => ease(v, want.at[i], dt))
      view.slide = view.slide.map((v, i) => ease(v, want.slide[i], dt, 9))
      view.eye = view.eye.map((v, i) => ease(v, want.eye[i], dt, 9))
      return before !== JSON.stringify(view) || !!(want.inside && (going.on || going.side || going.up))
    },
    floorAt: (x, y, z) => floorAt(view, x, y, z),
  }
  return camera
}
