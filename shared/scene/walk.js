// Where people in the restaurant scene can walk, and the way there: a grid of
// the floor with the equipment taken out, and the shortest way over it.
// Pure arithmetic, in metres (docs/RESTAURANT_SCENE.md). Each level has a grid of
// its own, and stairs, escalators and lifts (ways.js) join them: a place is
// [x, y, level], the level left out being the ground floor.

import { footprintOf, frameOf } from './frame.js'
import { PASSES, onLevel, wallPieces } from './floor.js'
import { groundOf } from './levels.js'
import { along, inside as cross } from './shape.js'
import { isWay, lanesOf } from './ways.js'

const CELL = 0.2
const BODY = 0.2 // half a person, kept clear of things

function edgeDistance(pts, x, y) {
  let best = Infinity
  pts.forEach(([ax, ay], i) => {
    const [bx, by] = pts[(i + 1) % pts.length]
    const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2))
    best = Math.min(best, Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y))
  })
  return best
}

/** The floor under a door, from one side of its wall to the other: rooms a wall's thickness apart are joined by it. */
function sill(item) {
  const f = frameOf(item)
  const [w, d] = [f.size[0] / 2, 0.4]
  return [[-w, d], [w, d], [w, -d], [-w, -d]].map(([a, b]) => [0, 1].map(k => f.mid[k] + f.right[k] * a + f.n[k] * b))
}

/** One level (onLevel()). */
function gridOf(plan) {
  const [x1, y1, x2, y2] = plan.view.map(v => v / 1000)
  const cols = Math.ceil((x2 - x1) / CELL)
  const rows = Math.ceil((y2 - y1) / CELL)
  const rooms = (plan.rooms || []).map(r => r.outline.map(p => p.map(v => v / 1000)))
  const solids = [
    ...(plan.items || []).filter(i => i.solid !== false && (i.z?.[0] ?? 0) < 1200).map(footprintOf),
    ...(plan.walls || []).flatMap(w => { const long = Math.hypot(w.line[1][0] - w.line[0][0], w.line[1][1] - w.line[0][1]); return wallPieces(w, plan.items).filter(p => p.low < 1200).map(p => [p.from, p.to].map(v => along(...w.line, v / long).map(c => c / 1000))) }),
  ]
  const sills = (plan.items || []).filter(i => PASSES.has(i.kind)).map(sill)
  const free = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const [x, y] = [x1 + (c + 0.5) * CELL, y1 + (r + 0.5) * CELL]
      if (!rooms.some(p => cross(p, [x, y])) && !sills.some(p => cross(p, [x, y]))) continue
      if (solids.some(p => (p.length > 2 && cross(p, [x, y])) || edgeDistance(p, x, y) < BODY)) continue
      free[r * cols + c] = 1
    }
  }
  const middle = i => [x1 + ((i % cols) + 0.5) * CELL, y1 + (Math.floor(i / cols) + 0.5) * CELL]
  function nearest([x, y]) {
    let best = -1
    let far = Infinity
    for (let i = 0; i < free.length; i += 1) {
      if (!free[i]) continue
      const [cx, cy] = middle(i)
      const d = (cx - x) ** 2 + (cy - y) ** 2
      if (d < far) { far = d; best = i }
    }
    return best
  }

  /** The way from one place to another as corners to walk by; [to] alone when there is none. Round the people standing at `round`, where there is another way. */
  function path(from, to, round = []) {
    const beside = (x, y) => round.some(([a, b]) => Math.hypot(a - x, b - y) < 0.5)
    const dear = round.length ? Uint8Array.from(free, (f, i) => (f && beside(...middle(i)) ? 1 : 0)) : null
    const [a, b] = [nearest(from), nearest(to)]
    if (a < 0 || b < 0) return [to]
    const cost = new Float32Array(free.length).fill(Infinity)
    const back = new Int32Array(free.length).fill(-1)
    const open = [[0, a]]
    cost[a] = 0
    const [bx, by] = middle(b)
    while (open.length) {
      let k = 0
      for (let i = 1; i < open.length; i += 1) if (open[i][0] < open[k][0]) k = i
      const [, at] = open.splice(k, 1)[0]
      if (at === b) break
      const [c, r] = [at % cols, Math.floor(at / cols)]
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (!dr && !dc) continue
          const [nc, nr] = [c + dc, r + dr]
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue
          const n = nr * cols + nc
          if (!free[n] || (dr && dc && !(free[r * cols + nc] && free[nr * cols + c]))) continue
          const g = cost[at] + (dr && dc ? 1.414 : 1) + (dear?.[n] ? 15 : 0)
          if (g >= cost[n] - 1e-6) continue
          cost[n] = g
          back[n] = at
          const [mx, my] = middle(n)
          open.push([g + Math.hypot(mx - bx, my - by) / CELL, n])
        }
      }
    }
    if (a !== b && back[b] < 0) return [to]
    const cells = []
    for (let i = b; i >= 0; i = back[i]) cells.push(i)
    cells.reverse()
    const points = cells.map(middle)
    // Straight on where nothing is in the way.
    const out = [points[0]]
    let i = 0
    while (i < points.length - 1) {
      let j = points.length - 1
      while (j > i + 1 && !clear(points[i], points[j], round.length ? beside : null)) j -= 1
      out.push(points[j])
      i = j
    }
    return out.slice(1).length ? out.slice(1) : [middle(b)]
  }
  function clear([ax, ay], [bx, by], beside) {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2))
    for (let i = 0; i <= n; i += 1) {
      const [x, y] = [ax + (bx - ax) * i / n, ay + (by - ay) * i / n]
      if (!isFree(x, y) || beside?.(x, y)) return false
    }
    return true
  }
  function isFree(x, y) {
    const c = Math.floor((x - x1) / CELL)
    const r = Math.floor((y - y1) / CELL)
    return c >= 0 && r >= 0 && c < cols && r < rows && free[r * cols + c] === 1
  }
  // Which piece of floor each spot is part of: there is a way between two of one piece.
  const piece = new Int32Array(free.length).fill(-1)
  let pieces = 0
  for (let i = 0; i < free.length; i += 1) {
    if (!free[i] || piece[i] >= 0) continue
    const todo = [i]
    piece[i] = pieces
    while (todo.length) {
      const at = todo.pop()
      const c = at % cols
      for (const n of [c ? at - 1 : -1, c < cols - 1 ? at + 1 : -1, at - cols, at + cols]) if (n >= 0 && n < free.length && free[n] && piece[n] < 0) { piece[n] = pieces; todo.push(n) }
    }
    pieces += 1
  }
  return { path, isFree, near: p => { const i = nearest(p); return i < 0 ? [p[0], p[1]] : middle(i) }, pieceAt: p => { const i = nearest(p); return i < 0 ? -1 : piece[i] } }
}

const PACE = 1.35 // metres a second, to compare ways with
const NEAR_GATE = 0.5 // where nobody can stand this near, nobody can step on

export function makeWalk(plan) {
  const ground = groundOf(plan)
  const grids = new Map((plan.levels || [{ id: undefined }]).map(l => [l.id, gridOf(onLevel(plan, l.id))]))
  const on = level => grids.get(level ?? ground) || grids.get(ground)
  const lanes = (plan.levels ? plan.items : []).filter(isWay).flatMap(i => lanesOf(plan, i)).map(l => {
    const ends = [[l.on, l.from], [l.off, l.to]].map(([p, level]) => { const n = on(level).isFree(...p) ? p : on(level).near(p); return { at: n, open: Math.hypot(n[0] - p[0], n[1] - p[1]) < NEAR_GATE, piece: on(level).pieceAt(p) } })
    // On and off where someone can stand, which may be a little beside.
    const [a, b] = ends.map(e => e.at)
    const line = l.line && [[...a, l.line[0][2]], ...l.line.slice(1, -1), [...b, l.line.at(-1)[2]]]
    return { ...l, on: a, off: b, line, starts: ends[0], ends: ends[1], open: ends.every(e => e.open) }
  })
  const between = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / PACE

  /**
   * The next leg from one place to another: { path, lane }, `lane` what they take
   * at the end of it (lanesOf()), null when it goes all the way there. Null with no way
   * there at all. `lifts`: someone who would rather not climb.
   */
  function route(from, to, lifts = false) {
    const [a, b] = [from, to].map(p => ({ level: p[2] ?? ground, piece: on(p[2]).pieceAt(p) }))
    if (a.level === b.level && (a.piece === b.piece || !lanes.length)) return { path: on(a.level).path(from, to), lane: null }
    // The quickest first: from each lane's end to every lane that starts on that piece of floor.
    const best = new Map(lanes.map(l => [l, Infinity]))
    const first = new Map()
    const secs = l => l.secs + (l.kind === 'lift' ? (lifts ? -12 : 8) : lifts ? 20 : 0)
    for (const l of lanes) if (l.open && l.from === a.level && l.starts.piece === a.piece) { best.set(l, between(from, l.on) + secs(l)); first.set(l, l) }
    const done = new Set()
    let end = null
    for (;;) {
      let l = null
      for (const [k, v] of best) if (!done.has(k) && v < Infinity && (!l || v < best.get(l))) l = k
      if (!l) break
      done.add(l)
      if (l.to === b.level && l.ends.piece === b.piece) { const all = best.get(l) + between(l.off, to); if (!end || all < end.all) end = { all, lane: first.get(l) } }
      for (const m of lanes) {
        if (!m.open || done.has(m) || m.way === l.way || m.from !== l.to || m.starts.piece !== l.ends.piece) continue
        const by = best.get(l) + between(l.off, m.on) + secs(m)
        if (by < best.get(m)) { best.set(m, by); first.set(m, first.get(l)) }
      }
    }
    return end && { path: on(a.level).path(from, end.lane.on), lane: end.lane }
  }

  return {
    route, lanes,
    /** Across one level: the one it starts on. */
    path: (from, to, round) => on(from[2]).path(from, to, round),
    isFree: (x, y, level) => on(level).isFree(x, y),
    near: p => { const at = on(p[2]).near(p); return p[2] == null ? at : [...at, p[2]] },
    /** Someone can get from one place to another. */
    reaches: (from, to) => (from[2] === to[2] && on(from[2]).pieceAt(from) === on(to[2]).pieceAt(to)) || (lanes.length > 0 && !!route(from, to)),
  }
}
