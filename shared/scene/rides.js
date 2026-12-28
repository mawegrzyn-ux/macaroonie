// People on stairs, escalators and in lifts (docs/RESTAURANT_SCENE.md 12). They
// walk to where one steps on (crowd.js), are moved from there to where one
// steps off, and walk on. Pure arithmetic in metres, tried without a browser.
//
//   someone who waits to step on    p.takes: the lane (lanesOf(), ways.js)
//   someone on it                   p.ride: { lane, ... }, with p.level and p.up (over that level's floor)
//
// states: { way id: { z, doors: { level: 0 to 1 } } } of a lift, { run } metres an
// escalator's steps have gone. Nothing here moves with nobody on it or waiting.

import { cabinOf, isWay, placer, shapeOf, riseOf, turner } from './ways.js'
import { levelOf, upOf } from './levels.js'

const APART = 0.62     // on stairs and escalators, along the line
const CLIMBS = 0.48    // of their own pace
const BELT = 0.5       // an escalator's, metres a second
const [FASTEST, GAINS] = [1, 0.7]
const DOOR_SECS = 1.3
const STAYS = 1.4      // a lift's door stays open this long after the last one in or out
const IN_OUT = 0.9     // metres a second through its door
const EACH = 0.52      // of cabin floor a person takes, each way

const ease = t => t * t * (3 - 2 * t)

/** A lane's line by how far along it one is: { at: [x, y], u, look }. */
function courseOf(line) {
  const runs = line.slice(1).map((q, i) => Math.hypot(...q.map((v, k) => v - line[i][k])))
  const long = runs.reduce((a, b) => a + b, 0)
  return {
    long,
    at(s) {
      let [i, left] = [0, Math.max(0, Math.min(long, s))]
      while (i < runs.length - 1 && left > runs[i]) { left -= runs[i]; i += 1 }
      const t = runs[i] ? left / runs[i] : 0
      const [p, q] = [line[i], line[i + 1]]
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      return { at: [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], u: p[2] + (q[2] - p[2]) * t, look: [(q[0] - p[0]) / l, (q[1] - p[1]) / l] }
    },
  }
}

/** `walk`: makeWalk()'s, whose lanes people take. done(p): they have stepped off, on `p.level`: where next is the caller's. */
export function makeRides(plan, walk, done) {
  const states = {}
  const lifts = new Map()
  const courses = new Map()
  for (const item of plan.levels ? plan.items.filter(isWay) : []) {
    if (item.kind !== 'lift') { for (const l of walk.lanes.filter(x => x.way === item.id)) courses.set(l.way + ':' + l.from, courseOf(l.line)); if (item.kind === 'escalator') states[item.id] = { run: 0 }; continue }
    const { wide, deep } = cabinOf(item)
    const { cabin } = shapeOf(item, riseOf(plan, item))
    const [put, turn] = [placer(item), turner(item)]
    const [cols, rows] = [wide, deep].map(v => Math.max(1, Math.floor(v / 1000 / EACH)))
    // The back is filled first.
    const seats = Array.from({ length: Math.min(12, cols * rows) }, (_, i) => put([((i % cols) + 0.5) / cols * wide - wide / 2, cabin[1] - deep / 2 + (Math.floor(i / cols) + 0.5) / rows * deep]).map(v => v / 1000))
    const door = put([0, cabin[1] + deep / 2 + 100]).map(v => v / 1000)
    const stops = item.joins.map(id => ({ id, z: (upOf(plan, id) - upOf(plan, item.joins[0])) / 1000 }))
    const state = states[item.id] = { z: 0, doors: Object.fromEntries(stops.map(s => [s.id, 0])) }
    lifts.set(item.id, { stops, seats, door, out: turn([0, 1]), state, at: stops[0], phase: 'shut', stay: 0, v: 0, to: null })
  }

  function off(p) {
    const { lane } = p.ride
    p.pos = [...lane.off]
    p.level = lane.to
    p.up = 0
    p.ride = null
    p.speed = 0
    done(p)
  }

  /** On stairs and escalators. */
  function climb(people, dt) {
    const riders = people.filter(p => p.ride?.s != null).sort((a, b) => b.ride.s - a.ride.s)
    const running = new Set()
    const last = new Map() // the one before them on the same lane
    for (const p of riders) {
      const { ride } = p
      const key = ride.lane.way + ':' + ride.lane.from
      const course = courses.get(key)
      const belt = ride.lane.kind === 'escalator'
      if (belt) running.add(ride.lane.way)
      const pace = belt ? BELT : p.pace * CLIMBS
      const most = belt ? Infinity : (last.get(key) ?? Infinity) - APART
      const s = Math.max(ride.s, Math.min(ride.s + pace * dt, most))
      if (!belt) p.walked = (p.walked || 0) + (s - ride.s)
      p.speed = belt || s === ride.s ? 0 : pace
      ride.s = s
      last.set(key, s)
      if (s >= course.long - 0.01) { off(p); continue }
      const now = course.at(s)
      // From where they stood to the line, in the first steps.
      const t = 1 - ease(Math.min(1, s / 0.6))
      p.pos = [now.at[0] + ride.beside[0] * t, now.at[1] + ride.beside[1] * t]
      p.up = now.u
      const turn = 1 - Math.exp(-7 * dt)
      const mix = [0, 1].map(k => p.look[k] + (now.look[k] - p.look[k]) * turn)
      const m = Math.hypot(...mix)
      p.look = m > 0.05 ? mix.map(v => v / m) : now.look
    }
    for (const id of running) states[id].run += BELT * dt
    for (const p of people) {
      if (!p.takes || p.takes.kind === 'lift' || p.ride || p.path.length || p.hidden) continue
      const key = p.takes.way + ':' + p.takes.from
      if ((last.get(key) ?? Infinity) < APART + 0.1) continue
      const course = courses.get(key)
      const start = course.at(0)
      p.ride = { lane: p.takes, s: 0, beside: [p.pos[0] - start.at[0], p.pos[1] - start.at[1]], walks: p.takes.kind === 'stairs' }
      p.takes = null
      p.doing = null
      // They are drawn on the stairs from the lowest floor, whichever way they go.
      const { way, from } = p.ride.lane
      p.up = start.u
      p.level = plan.items.find(i => i.id === way).joins[0]
      last.set(way + ':' + from, 0)
    }
  }

  /** The level a height in a lift's shaft belongs to: the nearest floor. */
  const nearest = (l, z) => l.stops.reduce((a, b) => (Math.abs(b.z - z) < Math.abs(a.z - z) ? b : a))

  function lift(id, l, people, dt) {
    const riders = people.filter(p => p.ride?.lane.way === id)
    const calls = people.filter(p => p.takes?.way === id && !p.path.length && !p.hidden && !p.ride)
    const taken = new Set(riders.map(p => p.ride.seat))
    const free = l.seats.findIndex((_, i) => !taken.has(i))
    const here = calls.filter(p => p.level === l.at.id)
    const wanted = () => {
      const to = riders.length ? riders.map(p => l.stops.find(s => s.id === p.ride.lane.to)) : calls.map(p => l.stops.find(s => s.id === p.level))
      const other = to.filter(s => s && s !== l.at)
      if (!other.length) return null
      // On the way it was going first, then back.
      const ahead = other.filter(s => Math.sign(s.z - l.at.z) === l.way)
      const pick = (ahead.length ? ahead : other).reduce((a, b) => (Math.abs(b.z - l.at.z) < Math.abs(a.z - l.at.z) ? b : a))
      l.way = Math.sign(pick.z - l.at.z)
      return pick
    }
    const { state } = l
    if (l.phase === 'moving') {
      const left = Math.abs(l.to.z - state.z)
      l.v = Math.min(l.v + GAINS * dt, FASTEST, Math.sqrt(2 * GAINS * left) + 0.03)
      if (left <= l.v * dt + 0.002) { state.z = l.to.z; l.at = l.to; l.v = 0; l.phase = 'opening' } else state.z += Math.sign(l.to.z - state.z) * l.v * dt
    } else if (l.phase === 'opening') {
      const d = state.doors[l.at.id] = Math.min(1, state.doors[l.at.id] + dt / DOOR_SECS)
      if (d >= 1) { l.phase = 'open'; l.stay = STAYS }
    } else if (l.phase === 'open') {
      const busy = riders.some(p => p.ride.t < 1 || p.ride.leaves)
      const out = riders.find(p => p.ride.lane.to === l.at.id && !p.ride.leaves)
      if (busy) l.stay = STAYS
      else if (out) { Object.assign(out.ride, { leaves: true, t: 0 }); l.stay = STAYS } else if (here.length && free >= 0) {
        const p = here[0]
        p.ride = { lane: p.takes, seat: free, t: 0, from: [...p.pos] }
        p.takes = null
        p.doing = null
        l.stay = STAYS
      } else { l.stay -= dt; if (l.stay <= 0) l.phase = 'closing' }
    } else if (l.phase === 'closing') {
      const d = state.doors[l.at.id] = Math.max(0, state.doors[l.at.id] - dt / DOOR_SECS)
      if (here.length && free >= 0) l.phase = 'opening'
      else if (d <= 0) l.phase = 'shut'
    } else if ((here.length && free >= 0) || riders.some(p => p.ride.lane.to === l.at.id)) l.phase = 'opening'
    else { l.to = wanted(); if (l.to) l.phase = 'moving' }

    for (const p of people) {
      const { ride } = p
      if (ride?.lane.way !== id) continue
      const seat = l.seats[ride.seat]
      if (ride.t < 1) {
        // Through the middle of the door: in from where they stood, or out to where one steps off.
        const way = ride.leaves ? [seat, l.door, ride.lane.off] : [ride.from, l.door, seat]
        const legs = [Math.hypot(way[1][0] - way[0][0], way[1][1] - way[0][1]), Math.hypot(way[2][0] - way[1][0], way[2][1] - way[1][1])]
        const long = legs[0] + legs[1] || 1
        ride.t = Math.min(1, ride.t + IN_OUT * dt / long)
        p.walked = (p.walked || 0) + IN_OUT * dt
        p.speed = IN_OUT
        ride.walks = true
        const s = ride.t * long
        const k = s < legs[0] ? 0 : 1
        const f = legs[k] ? (s - (k ? legs[0] : 0)) / legs[k] : 1
        p.pos = [0, 1].map(i => way[k][i] + (way[k + 1][i] - way[k][i]) * f)
        const d = [0, 1].map(i => way[k + 1][i] - way[k][i])
        const m = Math.hypot(...d)
        if (m > 0.01) p.look = d.map(v => v / m)
        if (ride.t >= 1) {
          if (ride.leaves) { p.up = 0; off(p); continue }
          p.speed = 0
          ride.walks = false
          p.look = [...l.out]
        }
      } else p.pos = [...seat]
      const near = nearest(l, state.z)
      p.level = near.id
      p.up = state.z - near.z
    }
  }

  return {
    states,
    step(people, dt) {
      climb(people, dt)
      for (const [id, l] of lifts) lift(id, l, people, dt)
    },
    get busy() { return [...lifts.values()].some(l => l.phase !== 'shut') },
  }
}

/** How high over the street a person's feet are, in metres. */
export const heightOf = (plan, p) => (levelOf(plan, p.level)?.up ?? 0) / 1000 + (p.up || 0)
