// Where people in the restaurant scene can walk, and the way there: a grid of
// the floor with the equipment taken out, and the shortest way over it.
// Pure arithmetic, in metres (docs/RESTAURANT_SCENE.md).

import { footprintOf } from './frame.js'

const CELL = 0.2
const BODY = 0.2 // half a person, kept clear of things

const cross = (pts, x, y) => {
  let odd = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [ax, ay] = pts[i]
    const [bx, by] = pts[j]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd
  }
  return odd
}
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

export function makeWalk(plan) {
  const [x1, y1, x2, y2] = plan.view.map(v => v / 1000)
  const cols = Math.ceil((x2 - x1) / CELL)
  const rows = Math.ceil((y2 - y1) / CELL)
  const rooms = (plan.rooms || []).map(r => r.outline.map(p => p.map(v => v / 1000)))
  const solids = [
    ...(plan.items || []).filter(i => i.solid !== false && (i.z?.[0] ?? 0) < 1200).map(footprintOf),
    ...(plan.walls || []).filter(w => (w.z?.[0] ?? 0) < 1200).map(w => w.line.map(p => p.map(v => v / 1000))),
  ]
  const free = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const [x, y] = [x1 + (c + 0.5) * CELL, y1 + (r + 0.5) * CELL]
      if (!rooms.some(p => cross(p, x, y))) continue
      if (solids.some(p => (p.length > 2 && cross(p, x, y)) || edgeDistance(p, x, y) < BODY)) continue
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
  return { path, isFree, near: p => middle(nearest(p)) }
}
