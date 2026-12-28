// How people in the restaurant scene move among each other (docs/RESTAURANT_SCENE.md
// 10): each walks their own way (walk.js) at their own pace, starts and stops
// gently, steps to the right of whoever comes towards them, slows down behind
// whoever walks ahead, and never stands in another or in a thing. Pure
// arithmetic, in metres.
//
// Someone who gets nowhere looks for another way, and after a few seconds
// slips past: an order's guest must never be stuck in a doorway for good.

export const APART = 0.46   // two people's middles are never nearer
const SEES = 1.15           // how far ahead someone is noticed
const GAINS = 2.6           // metres a second, each second
const STEP = 0.05           // the longest moment worked out at once
const STUCK = 1.2
const SLIPS = 4

const len = (x, y) => Math.hypot(x, y)
const moving = p => p.path.length > 0

export function makeCrowd(walk) {
  // Whoever is on stairs, an escalator or in a lift is rides.js's.
  const clear = p => !p.hidden && !p.ride && !(p.slips > 0)

  /** A place near [x, y] where nobody stands: the place itself when it is empty. */
  function room([x, y, level], people, self = null) {
    const taken = people.filter(p => p !== self && !p.hidden && !p.ride && p.level === level).map(p => (moving(p) ? p.path.at(-1) : p.pos))
    const empty = (a, b) => taken.every(t => len(t[0] - a, t[1] - b) >= APART + 0.04)
    const at = walk.near([x, y, level])
    if (empty(at[0], at[1])) return at
    for (let r = 0.5; r < 2.6; r += 0.25) {
      for (let i = 0; i < 16; i += 1) {
        const [a, b] = [at[0] + Math.cos(i * Math.PI / 8) * r, at[1] + Math.sin(i * Math.PI / 8) * r]
        if (walk.isFree(a, b, level) && empty(a, b)) return [a, b, level]
      }
    }
    return at
  }

  function arrive(p) {
    p.path = []
    p.speed = 0
    p.since = 0
    p.slips = 0
    p.tried = false
    if (p.arrive && !p.takes) p.look = p.arrive
  }

  function one(p, people, dt) {
    let to = p.path[0]
    // Past a corner, or as good as at it: on to the next.
    while (p.path.length > 1 && (len(to[0] - p.pos[0], to[1] - p.pos[1]) < 0.14)) { p.path.shift(); p.near = Infinity; to = p.path[0] }
    const last = p.path.length === 1
    const [dx, dy] = [to[0] - p.pos[0], to[1] - p.pos[1]]
    const d = len(dx, dy)
    if (d < 0.03) { if (last) arrive(p); else p.path.shift(); return }
    const dir = [dx / d, dy / d]
    let want = last ? Math.min(p.pace, Math.sqrt(2 * 1.5 * d) + 0.12) : p.pace
    let aside = 0
    if (!(p.slips > 0)) {
      for (const q of people) {
        if (q === p || q.level !== p.level || !clear(q)) continue
        const [rx, ry] = [q.pos[0] - p.pos[0], q.pos[1] - p.pos[1]]
        const far = len(rx, ry)
        if (far > SEES || far < 1e-6) continue
        // Someone stands where this one is going: near enough is there.
        if (last && !moving(q) && far < APART + 0.12 && len(to[0] - q.pos[0], to[1] - q.pos[1]) < APART) { arrive(p); return }
        const ahead = (rx * dir[0] + ry * dir[1]) / far
        if (ahead < 0.35) continue
        const along = moving(q) ? (q.look[0] * dir[0] + q.look[1] * dir[1]) * q.speed : 0
        if (along > p.pace * 0.4) {
          // Going the same way: behind them, at their pace.
          if (far < 0.85) want = Math.min(want, along * (far < 0.6 ? 0.7 : 1))
          continue
        }
        // Which side they are on; keep right of someone straight ahead.
        const side = rx * -dir[1] + ry * dir[0]
        const push = (SEES - far) / (SEES - APART)
        aside += (Math.abs(side) < 0.08 ? 1 : -Math.sign(side)) * Math.min(1.4, push * 1.5)
        if (far < 0.62) want *= 0.55
      }
    }
    p.speed += Math.max(-GAINS * 2 * dt, Math.min(GAINS * dt, want - p.speed))
    const go = p.speed * dt
    let h = [dir[0] - dir[1] * aside, dir[1] + dir[0] * aside]
    const l = len(...h)
    h = [h[0] / l, h[1] / l]
    const far = Math.min(go, d)
    const tries = [h, dir, [Math.sign(h[0]) || 1, 0], [0, Math.sign(h[1]) || 1]]
    const next = tries.map(v => [p.pos[0] + v[0] * far, p.pos[1] + v[1] * far]).find(v => walk.isFree(...v, p.level))
    if (next) p.pos = next
    else p.speed = 0
    const turn = 1 - Math.exp(-9 * dt)
    const face = next ? h : dir
    const mix = [p.look[0] + (face[0] - p.look[0]) * turn, p.look[1] + (face[1] - p.look[1]) * turn]
    const m = len(...mix)
    p.look = m > 0.05 ? [mix[0] / m, mix[1] / m] : [face[1], -face[0]]
    // Getting nowhere: another way round, then past.
    const left = len(to[0] - p.pos[0], to[1] - p.pos[1])
    if (left < (p.near ?? Infinity) - 0.04) { p.near = left; p.since = 0 } else p.since = (p.since || 0) + dt
    if (p.slips > 0) p.slips -= dt
    if (p.since > STUCK && !p.tried) {
      p.tried = true
      p.near = Infinity
      p.path = walk.path([...p.pos, p.level], p.path.at(-1), people.filter(q => q !== p && q.level === p.level && !q.hidden && !q.ride && !moving(q)).map(q => q.pos))
    } else if (p.since > SLIPS) { p.slips = 1.6; p.since = 0; p.tried = false }
  }

  /** Nobody in another: whoever walks gives way to whoever stands. */
  function apart(people) {
    for (let i = 0; i < people.length; i += 1) {
      const p = people[i]
      if (!clear(p)) continue
      for (let j = i + 1; j < people.length; j += 1) {
        const q = people[j]
        if (q.level !== p.level || !clear(q)) continue
        let [dx, dy] = [q.pos[0] - p.pos[0], q.pos[1] - p.pos[1]]
        let d = len(dx, dy)
        if (d >= APART) continue
        const [mp, mq] = [moving(p), moving(q)]
        if (!mp && !mq) continue
        if (d < 1e-3) { [dx, dy, d] = [1e-3, 0, 1e-3] }
        // A step at a time: whoever gets off an escalator among others isn't thrown aside.
        const by = Math.min(APART - d, 0.08) / d
        const shift = (o, share) => {
          const at = [o.pos[0] + dx * by * share, o.pos[1] + dy * by * share]
          if (walk.isFree(...at, o.level)) o.pos = at
        }
        if (mp) shift(p, mq ? -0.5 : -1)
        if (mq) shift(q, mp ? 0.5 : 1)
      }
    }
  }

  return {
    room,
    step(people, time) {
      let left = time
      while (left > 1e-6) {
        const dt = Math.min(STEP, left)
        left -= dt
        const walkers = people.filter(p => !p.hidden && !p.ride && moving(p))
        if (!walkers.length) return
        const from = walkers.map(p => p.pos)
        for (const p of walkers) one(p, people, dt)
        apart(people)
        walkers.forEach((p, i) => { p.walked = (p.walked || 0) + len(p.pos[0] - from[i][0], p.pos[1] - from[i][1]) })
      }
    },
  }
}
