// Arithmetic for a hand that builds in the 3D room (docs/RESTAURANT_SCENE.md 13,
// the store designer's Room3d): which way an arrow key moves a thing on the plan
// when it is seen from a side, and how far a thing is turned by its handle.
// Pure, in the plan's own directions: x to the right, y down the sheet.

export const STEP = 50 // millimetres an arrow key moves a thing
const SNAP = 15        // degrees

/**
 * The step on the plan, in millimetres, for an arrow pressed while the room is
 * seen from `turn` (camera.js): `side` 1 is right in the picture, `on` 1 is away
 * from who looks. Always along one side of the plan, the nearest to it.
 */
export function stepSeen(turn, side, on) {
  const x = Math.cos(turn) * side - Math.sin(turn) * on
  const y = -Math.sin(turn) * side - Math.cos(turn) * on
  return Math.abs(x) >= Math.abs(y) ? [Math.sign(x) * STEP, 0] : [0, Math.sign(y) * STEP]
}

/** The way a thing looks (degrees, 0 is down the sheet and 90 to the right) with its handle pulled to `to`, both in millimetres, in steps of 15; `was` while the finger is on its middle. */
export function turnedTo(mid, to, was) {
  const [dx, dy] = [to[0] - mid[0], to[1] - mid[1]]
  if (Math.hypot(dx, dy) < 20) return was
  return ((Math.round(Math.atan2(dx, dy) * 180 / Math.PI / SNAP) * SNAP) % 360 + 360) % 360
}

/**
 * How far a thing leans or tips (degrees, -175 to 180 in steps of 5) with its handle pulled to `to`, in pixels: the angle
 * whose place in the picture, `seen(angle)`, is nearest. Seen from its side a handle's round is a line, where two angles
 * are in one place: then the one nearest to `was`.
 */
export function pulledTo(seen, to, was) {
  let best = { a: was, off: Infinity }
  for (let a = -175; a <= 180; a += 5) {
    const p = seen(a)
    if (!p) continue
    const from = Math.abs(((a - was) % 360 + 540) % 360 - 180)
    const off = Math.hypot(p[0] - to[0], p[1] - to[1]) + from * 0.1
    if (off < best.off) best = { a, off }
  }
  return best.a
}

/** How near a line a thing sticks to it, in millimetres, for `pixels` of the picture where a metre is `long` pixels. */
export const reachOf = (pixels, long) => Math.max(30, Math.min(250, pixels / Math.max(1, long) * 1000))
