// The floor from straight above in the store designer (pages/StoreDesigner.jsx):
// a tap picks a thing, a drag moves the one that is picked (a mouse moves any),
// a drag on the floor moves the sheet, two fingers bring it closer. Where a
// thing goes when it is let go is moveTo()'s (shared/scene/edit.js). A drag is
// drawn here and told once, at its end, so it is one step for Undo.
//
// `picked` are the ids of what is picked. With `several`, or Shift or Ctrl held, a tap adds one
// or takes it out, and a drag draws a box round more (onTap(hits, adds), onPick(ids): shared/scene/several.js).
//
// A piece of wall drawn from above (shared/scene/piece.js) has its corners to drag while it is picked.
//
// One level is on the sheet, the one under it faint below. With `mode` 'rooms' the
// rooms are changed instead (shared/scene/rooms.js): a corner, a side, a wall or
// a whole room is picked (`part`) and dragged. With `draw`, a list of corners,
// each tap adds one, and a tap on the first closes the room.
//
// `drawing` ({ picture, x, y, wide, deep }) lies under it all to trace; with `moving` a
// drag moves that and nothing else (onDrawing({ x, y })).

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { BoxSelect, Maximize, Minus, Plus } from 'lucide-react'
import { Btn, IconBtn, pickedCls } from '@/components/kit'
import { coldOf } from '@shared/scene/cold.js'
import { coldRoomOf, footprintOf, frameOf, leanOf, solidsOf, tableOf } from '@shared/scene/frame.js'
import { boxOf, find, moveTo } from '@shared/scene/edit.js'
import { boxed, moveAll, withGroup } from '@shared/scene/several.js'
import { onLevel, wallPieces } from '@shared/scene/floor.js'
import { nextTo } from '@shared/scene/levels.js'
import { fromFront, isWallPiece } from '@shared/scene/piece.js'
import { addPoint, movePoint } from '@shared/scene/pieceEdit.js'
import { addCorner, moveCorner, moveRoom, moveSide, moveWall, moveWallEnd, roomOf, stickTo, wallById } from '@shared/scene/rooms.js'
import { along, areaOf as sizeOf, far, inside, sidesOf, toLine } from '@shared/scene/shape.js'
import { isWay, placer, shapeOf, spans } from '@shared/scene/ways.js'
import { facesOf, isPlatform, shapesFloor } from '@shared/scene/raised.js'
import { holeRails } from '@shared/scene/rails.js'
import { standsOn, thingOf } from '@shared/scene/things.js'
import { Brand, paleFloor } from './finishes'

const DRAG = 6      // a finger that moved less than this tapped
const REACH = 14    // how near a thing a tap still finds it, in pixels
const STICK = 12    // how near a line a thing sticks to it, in pixels
const HANDLE = 24   // a corner's: half of what a finger needs
const COLOURS = {
  'Counter, tills and kiosks': '#f3cfb8', Screens: '#8fa3c4', Cooking: '#f0b9a8', 'Keeping warm': '#f4c79a', 'Lights and plants': '#cfdfb4', Preparing: '#d3dbe1',
  'Fridges and stores': '#b9dbe8', 'Washing and cleaning': '#c3dcd4', 'Drinks, bar and coffee': '#d9c0ae', Tables: '#ecdcb6', Seating: '#e6cfa4', 'Stairs, lifts and floors': '#c9c2e6', 'Doors, windows and air': '#bcd3da', 'Signs, pictures and dividers': '#d9d4c9',
  Toilets: '#c8d6e6', Safety: '#f1c2bd', Outdoor: '#cde0b9',
}
const FLOORS = { stone: '#f1ece2', kitchen: '#e9ecee', green: '#e0ede4', dark: '#e2e1e6', wood: '#efe3d3' }

const pointsOf = pts => pts.map(p => p.join(',')).join(' ')
const cornersOf = item => footprintOf(item).map(p => p.map(v => v * 1000))
const areaOf = pts => Math.abs(pts.reduce((n, [x, y], i) => { const [a, b] = pts[(i + 1) % pts.length]; return n + x * b - a * y }, 0)) / 2
/** How far a point is from an outline: 0 inside it. */
function away(pts, [x, y]) {
  let [odd, best] = [false, Infinity]
  pts.forEach(([ax, ay], i) => {
    const [bx, by] = pts[(i + 1) % pts.length]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd
    const l = (bx - ax) ** 2 + (by - ay) ** 2 || 1
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l))
    best = Math.min(best, Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y))
  })
  return odd ? 0 : best
}
/** Where a thing's name goes: its middle, or for a corner counter the spot on it nearest to that. */
function nameAt(pts, mid) {
  if (away(pts, mid) === 0) return mid
  let best = pts[0]
  pts.forEach((a, i) => pts.slice(i + 2).forEach(b => {
    const p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    if (away(pts, p) === 0 && Math.hypot(p[0] - mid[0], p[1] - mid[1]) < (best.far ?? Infinity)) best = Object.assign(p, { far: Math.hypot(p[0] - mid[0], p[1] - mid[1]) })
  }))
  return best
}
/** A wall as thick as it is, outside the line it is drawn by, less its doors and windows: [{ pts, low }]. */
function wallShapes(w, things) {
  const [a, b] = w.line
  const long = far(a, b) || 1
  const t = Math.min(500, Math.max(50, w.thick || 100))
  const [nx, ny] = [(b[1] - a[1]) / long * t, -(b[0] - a[0]) / long * t]
  return wallPieces(w, things).map(p => { const [c, d] = [along(a, b, p.from / long), along(a, b, p.to / long)]; return { low: p.low, pts: [c, d, [d[0] + nx, d[1] + ny], [c[0] + nx, c[1] + ny]] } })
}
const metres = mm => (mm / 1000).toFixed(2) + ' m'

/** What stairs, lifts and food lifts look like from above, over their outline. */
/** The balustrade round a hole in the floor, and the edges of a raised floor: the ones people go up by are thinner. */
function FloorMarks({ here, item, px }) {
  const f = frameOf(item)
  const put = ([a, b]) => [0, 1].map(k => ((f.mid[k] + f.right[k] * a + f.n[k] * b) * 1000).toFixed(1)).join(',')
  if (!isPlatform(item)) return holeRails(here, item).map(({ path }, i) => <polyline key={i} points={path.map(put).join(' ')} fill="none" stroke="#1b2026" strokeWidth={3 * px} data-testid="plan-rail" />)
  return facesOf(here.items, item).map(({ a, b, step }, i) => <line key={i} x1={a[0] * 1000} y1={a[1] * 1000} x2={b[0] * 1000} y2={b[1] * 1000} stroke="#1b2026" strokeOpacity={step ? 0.55 : 1} strokeWidth={(step ? 1.5 : 3) * px} data-testid={step ? 'plan-step' : 'plan-edge'} />)
}
/** A cold room as a drawing has it: its walls, and its door open with the way it swings. */
function ColdMarks({ item, px }) {
  const f = frameOf(item)
  const { door, at } = coldRoomOf(item)
  const put = (a, b) => [0, 1].map(k => ((f.mid[k] + f.right[k] * a + f.n[k] * b) * 1000).toFixed(1)).join(' ')
  const [hinge, out] = [at - door / 2, f.size[1] / 2]
  const r = door * 1000
  return (
    <g data-testid="cold-marks">
      {solidsOf(item).map((p, k) => <polygon key={k} points={pointsOf(cornersOf(p))} fill={coldOf(item).freezer ? '#2f6f9f' : '#5f97b0'} />)}
      <path d={`M${put(at + door / 2, out)}A${r} ${r} 0 0 1 ${put(hinge, out + door)}`} fill="none" stroke="#1b2026" strokeOpacity="0.6" strokeWidth={px} strokeDasharray={`${4 * px} ${3 * px}`} />
      <path d={`M${put(hinge, out)}L${put(hinge, out + door)}`} stroke="#1b2026" strokeWidth={3 * px} strokeLinecap="round" />
    </g>
  )
}
/** A piece of wall as the walls are drawn: paler where it starts over people's heads. */
function WallMarks({ item, px, wrong }) {
  const glass = item.options?.finish === 'glass'
  return solidsOf(item).map((p, k) => <polygon key={k} points={pointsOf(cornersOf(p))} fill={glass ? '#9fc4d4' : '#4b4f57'} fillOpacity={(p.z?.[0] ?? 0) > 1200 ? 0.3 : 1} stroke={wrong ? '#b3261e' : 'none'} strokeWidth={2.5 * px} data-testid="plan-wall-piece" />)
}
function WayMarks({ item, px }) {
  const s = shapeOf(item, item.rise)
  const put = placer(item)
  const line = pts => pts.map(p => put(p).join(',')).join(' ')
  if (item.kind === 'lift' || item.kind === 'foodLift') { const [a, b, c, d] = [[-1, -1], [1, 1], [1, -1], [-1, 1]].map(([x, y]) => put([x * s.size[0] / 2, y * s.size[1] / 2])); return <path d={`M${a}L${b}M${c}L${d}`} stroke="#1b2026" strokeOpacity="0.5" strokeWidth={px} /> }
  const lines = item.kind === 'escalator' ? s.lanes.map(l => (l.dir === 'up' ? l.line : [...l.line].reverse())) : [s.line]
  return (
    <g fill="none" stroke="#1b2026" strokeWidth={px}>
      {item.kind === 'stairs' && s.treads.map((t, i) => <polygon key={i} points={line(t.pts)} strokeOpacity="0.4" />)}
      {lines.map((l, i) => {
        const [p, q] = [put(l.at(-2)), put(l.at(-1))]
        const n = far(p, q) || 1
        const [e, w] = [[(q[0] - p[0]) / n, (q[1] - p[1]) / n], 9 * px]
        return <g key={i} strokeWidth={2 * px}><polyline points={line(l)} /><path d={`M${q[0] - e[0] * w - e[1] * w * 0.7} ${q[1] - e[1] * w + e[0] * w * 0.7}L${q[0]} ${q[1]}L${q[0] - e[0] * w + e[1] * w * 0.7} ${q[1] - e[1] * w - e[0] * w * 0.7}`} /></g>
      })}
    </g>
  )
}

export default function PlanSheet({ plan, level, picked, several = false, onSeveral, onTap, onPick, onPlan, wrong, middle, locked, mode = 'things', part = null, onPart, draw = null, onDraw, fit = 0, drawing = null, moving = false, onDrawing, children }) {
  const brand = useContext(Brand)
  const tint = f => (f && typeof f === 'object' ? paleFloor(f, brand) : FLOORS[f] || FLOORS.stone)
  const box = useRef(null)
  const [size, setSize] = useState(null)
  const [view, setView] = useState(null)      // { x, y (the middle, mm), mm: millimetres a pixel }
  const [drag, setDrag] = useState(null)      // { plan, lines } while a thing is being moved
  const [slid, setSlid] = useState(null)      // where the drawing is while it is being moved
  const [round, setRound] = useState(null)    // the box being drawn: [x1, y1, x2, y2]
  const current = drag?.plan || plan
  const shown = useMemo(() => onLevel(current, level), [current, level])
  const here = useMemo(() => onLevel(plan, level), [plan, level])
  const under = nextTo(plan, level, -1)?.id
  const below = useMemo(() => (under ? onLevel(plan, under) : null), [plan, under])
  const rooms = mode === 'rooms'

  const [x1, y1, x2, y2] = plan.view
  const whole = s => ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, mm: Math.max((x2 - x1) / (s.w - 24), (y2 - y1) / (s.h - 24)) })
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(100, e.contentRect.width), h: Math.max(100, e.contentRect.height) }))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  // The first size, or when the page asks (`fit`): the whole of it. Not at each change of a room, or it would run off under the finger.
  useEffect(() => { if (size) setView(whole(size)) }, [fit, !!size]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view) middle.current = [view.x, view.y] }, [view, middle])

  const closer = (by, at) => setView(v => {
    const most = whole(size).mm * 2.5
    const mm = Math.max(1, Math.min(most, v.mm / by))
    if (!at) return { ...v, mm }
    // The spot between the fingers stays between them.
    const [dx, dy] = [at[0] - size.w / 2, at[1] - size.h / 2]
    return { x: v.x + dx * (v.mm - mm), y: v.y + dy * (v.mm - mm), mm }
  })
  const spot = e => { const r = box.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const onFloor = ([px, py]) => [view.x + (px - size.w / 2) * view.mm, view.y + (py - size.h / 2) * view.mm]

  /** What is under a spot, the smallest first; the one picked already is last, so a second tap finds the next. */
  function finds(p) {
    const hits = here.items.map(i => { const pts = cornersOf(i); return { id: i.id, far: away(pts, p), area: areaOf(pts) } }).filter(h => h.far <= REACH * view.mm)
    const on = hits.filter(h => h.far === 0)
    return (on.length ? on.sort((a, b) => a.area - b.area) : hits.sort((a, b) => a.far - b.far)).map(h => h.id)
  }

  /** What of the rooms is under a spot: a corner or the + of the picked room first, then ends of the picked wall, sides, inner walls, rooms. */
  function partAt(p) {
    const near = HANDLE * view.mm
    const mine = part?.room && here.rooms.find(r => r.id === part.room)
    if (mine) {
      const i = mine.outline.reduce((b, q, k) => (far(q, p) < Math.min(near, b < 0 ? Infinity : far(mine.outline[b], p)) ? k : b), -1)
      if (i >= 0) return { kind: 'corner', room: mine.id, i }
      const k = sidesOf(mine.outline).findIndex(([a, b]) => far(a, b) > near * 4 && far(along(a, b, 0.5), p) < near)
      if (k >= 0) return { kind: 'plus', room: mine.id, i: k }
    }
    const wall = part?.kind === 'wall' && here.walls.find(w => w.id === part.wall && w.inner)
    if (wall) { const end = wall.line.findIndex(q => far(q, p) < near); if (end >= 0) return { kind: 'wall', wall: wall.id, end } }
    const inner = here.walls.find(w => w.inner && toLine(p, w.line).far < REACH * view.mm)
    if (inner) return { kind: 'wall', wall: inner.id }
    for (const r of [...(mine ? [mine] : []), ...here.rooms]) { const i = sidesOf(r.outline).findIndex(s => toLine(p, s).far < REACH * view.mm); if (i >= 0) return { kind: 'side', room: r.id, i } }
    const room = here.rooms.filter(r => inside(r.outline, p)).sort((a, b) => sizeOf(a.outline) - sizeOf(b.outline))[0]
    return room ? { kind: 'room', room: room.id } : null
  }
  const samePart = (a, b) => a && b && a.kind === b.kind && a.room === b.room && a.i === b.i && a.wall === b.wall

  /** The plan with a part of its rooms dragged by [dx, dy] millimetres, and the lines it stuck to. */
  function dragged(a, by) {
    const reach = STICK * view.mm
    const { p } = a
    const stick = (at, skip) => stickTo(plan, level, at, reach, { skip, below: under })
    if (p.kind === 'corner') { const was = roomOf(plan, p.room).outline[p.i]; const { at, lines } = stick([was[0] + by[0], was[1] + by[1]], was); return { plan: moveCorner(plan, p.room, p.i, at), lines } }
    if (p.kind === 'side') {
      const [c, d] = sidesOf(roomOf(plan, p.room).outline)[p.i]
      const l = far(c, d) || 1
      const out = [(d[1] - c[1]) / l, -(d[0] - c[0]) / l]
      // A straight side sticks to lines; a slanted one goes out by 5 cm.
      const go = by[0] * out[0] + by[1] * out[1]
      const flat = Math.abs(out[0]) < 0.001 || Math.abs(out[1]) < 0.001
      if (!flat) return { plan: moveSide(plan, p.room, p.i, Math.round(go / 50) * 50), lines: [] }
      const k = Math.abs(out[0]) > 0.5 ? 0 : 1
      const { at, lines } = stick([c[0] + out[0] * go, c[1] + out[1] * go], c)
      return { plan: moveSide(plan, p.room, p.i, (at[k] - c[k]) * out[k]), lines: lines.filter(x => (k ? x.y : x.x) != null) }
    }
    if (p.kind === 'wall') {
      const { line } = wallById(plan, p.wall)
      if (p.end != null) { const was = line[p.end]; const { at, lines } = stick([was[0] + by[0], was[1] + by[1]], was); return { plan: moveWallEnd(plan, p.wall, p.end, at), lines } }
      const { at, lines } = stick([line[0][0] + by[0], line[0][1] + by[1]], line[0])
      return { plan: moveWall(plan, p.wall, [at[0] - line[0][0], at[1] - line[0][1]]), lines }
    }
    const [first] = roomOf(plan, p.room).outline
    // Its own corners are no lines to stick to.
    const { at, lines } = stickTo({ ...plan, rooms: plan.rooms.filter(r => r.id !== p.room), walls: [] }, level, [first[0] + by[0], first[1] + by[1]], reach, { below: under })
    return { plan: moveRoom(plan, p.room, [at[0] - first[0], at[1] - first[1]]), lines }
  }

  // The corners of a picked piece of wall, as a room's: once it is seen large enough to be moved without them.
  const one = !rooms && !locked && !several && !draw && !moving && picked.length === 1 ? shown.items.find(i => i.id === picked[0] && isWallPiece(i) && !fromFront(i) && !leanOf(i)) : null
  const all = one && cornersOf(one)
  const piece = one && view && Math.hypot(...[0, 1].map(k => Math.max(...all.map(p => p[k])) - Math.min(...all.map(p => p[k])))) / view.mm > HANDLE * 5 ? one : null
  const edges = piece && all
  function pieceAt(p) {
    if (!piece) return null
    const near = HANDLE * view.mm
    const i = edges.reduce((b, q, k) => (far(q, p) < Math.min(near, b < 0 ? Infinity : far(edges[b], p)) ? k : b), -1)
    if (i >= 0) return { i }
    const plus = sidesOf(edges).findIndex(([a, b]) => far(a, b) > near * 4 && far(along(a, b, 0.5), p) < near)
    return plus < 0 ? null : { plus }
  }
  /** Its corner i put at a spot of the plan. */
  function pulled(i, to) {
    const item = find(plan, piece.id)
    const was = cornersOf(item)[i]
    const { at, lines } = stickTo(plan, level, [was[0] + to[0], was[1] + to[1]], STICK * view.mm, { below: under })
    const f = frameOf(item)
    const d = at.map((v, k) => v - f.mid[k] * 1000)
    return { plan: movePoint(plan, item.id, i, [d[0] * f.right[0] + d[1] * f.right[1], d[0] * f.n[0] + d[1] * f.n[1]]), lines }
  }

  const fingers = useRef(new Map())
  const act = useRef(null)
  function down(e) {
    if (!view || (e.pointerType === 'mouse' && e.button)) return
    // A number being typed is taken before anything else is picked.
    if (document.activeElement?.tagName === 'INPUT') document.activeElement.blur()
    const at = spot(e)
    fingers.current.set(e.pointerId, at)
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (fingers.current.size > 1) { act.current = { kind: 'pinch' }; setDrag(null); setSlid(null); setRound(null); return }
    if (moving && drawing) { act.current = { kind: 'drawing', from: at, view, far: 0 }; return }
    if (draw) { act.current = { kind: 'sheet', from: at, view, far: 0, draws: onFloor(at) }; return }
    if (rooms) {
      const p = partAt(onFloor(at))
      // A finger moves only what is picked; a mouse anything but a room, which is easily taken by mistake.
      const mine = p && p.kind !== 'plus' && !locked && (samePart({ ...p, end: undefined }, part) || p.kind === 'corner' || (e.pointerType === 'mouse' && p.kind !== 'room'))
      act.current = { kind: mine ? 'part' : 'sheet', p, from: at, view, far: 0 }
      return
    }
    const corner = pieceAt(onFloor(at))
    if (corner) { act.current = { kind: 'corner', ...corner, from: at, view, far: 0 }; return }
    const hits = finds(onFloor(at))
    const adds = several || e.shiftKey || e.ctrlKey || e.metaKey
    const mine = hits.some(h => picked.includes(h))
    const ids = mine ? picked : e.pointerType === 'mouse' && !adds && hits.length ? withGroup(plan, [hits[0]]) : []
    act.current = { kind: locked ? 'sheet' : ids.length ? 'move' : adds ? 'box' : 'sheet', ids, adds, from: at, hits, mid: ids.length === 1 ? boxOf(find(plan, ids[0])).mid : null, view, far: 0 }
  }
  function move(e) {
    const was = fingers.current.get(e.pointerId)
    const a = act.current
    if (!was || !a) return
    const at = spot(e)
    if (a.kind === 'pinch') {
      const two = [...fingers.current.values()]
      const before = Math.hypot(two[0][0] - two[1]?.[0], two[0][1] - two[1]?.[1])
      fingers.current.set(e.pointerId, at)
      const now = [...fingers.current.values()]
      // Two fingers move the sheet too: while several are picked one finger draws a box.
      if (now.length === 2) { const by = [0, 1].map(k => (now[0][k] + now[1][k] - two[0][k] - two[1][k]) / 2); setView(v => ({ ...v, x: v.x - by[0] * v.mm, y: v.y - by[1] * v.mm })) }
      if (now.length === 2 && before > 0) closer(Math.hypot(now[0][0] - now[1][0], now[0][1] - now[1][1]) / before, [(now[0][0] + now[1][0]) / 2, (now[0][1] + now[1][1]) / 2])
      return
    }
    fingers.current.set(e.pointerId, at)
    const [dx, dy] = [at[0] - a.from[0], at[1] - a.from[1]]
    a.far = Math.max(a.far, Math.hypot(dx, dy))
    if (a.far <= DRAG) return
    if (a.kind === 'sheet') { setView({ ...a.view, x: a.view.x - dx * a.view.mm, y: a.view.y - dy * a.view.mm }); return }
    if (a.kind === 'drawing') { a.now = { x: Math.round(drawing.x + dx * view.mm), y: Math.round(drawing.y + dy * view.mm) }; setSlid(a.now); return }
    if (a.kind === 'corner') { if (a.i != null) { a.now = pulled(a.i, [dx * view.mm, dy * view.mm]); setDrag(a.now) } return }
    if (a.kind === 'part') { a.now = dragged(a, [dx * view.mm, dy * view.mm]); setDrag(a.now); return }
    if (a.kind === 'box') { a.now = [...onFloor(a.from), ...onFloor(at)]; setRound(a.now); return }
    if (picked !== a.ids) onPick(a.ids)
    a.now = a.mid ? moveTo(plan, a.ids[0], [a.mid[0] + dx * view.mm, a.mid[1] + dy * view.mm], STICK * view.mm) : moveAll(plan, a.ids, [dx * view.mm, dy * view.mm], STICK * view.mm)
    setDrag(a.now)
  }
  function up(e) {
    const a = act.current
    if (!fingers.current.delete(e.pointerId) || fingers.current.size) return
    act.current = null
    setDrag(null)
    setSlid(null)
    setRound(null)
    if (!a || a.kind === 'pinch' || e.type !== 'pointerup') return
    if (a.kind === 'drawing') { if (a.now) onDrawing(a.now); return }
    if (draw) {
      if (a.far > DRAG) return
      if (draw.length > 2 && far(draw[0], a.draws) < HANDLE * view.mm) { onDraw(draw, true); return }
      const last = draw.at(-1)
      const { at } = stickTo(plan, level, a.draws, STICK * view.mm, { below: under })
      // Straight on from the corner before, or square to it, when it is nearly so.
      const p = at.map((v, k) => (last && Math.abs(v - last[k]) < STICK * view.mm ? last[k] : v))
      if (!last || far(last, p) > 50) onDraw([...draw, p])
      return
    }
    if (rooms) {
      if (a.far > DRAG) { if (a.now && a.now.plan !== plan) { onPlan(a.now.plan); onPart({ ...a.p, end: undefined }) } return }
      if (a.p?.kind === 'plus' && !locked) { onPlan(addCorner(plan, a.p.room, a.p.i)); onPart({ kind: 'corner', room: a.p.room, i: a.p.i + 1 }) } else onPart(a.p && { ...(a.p.kind === 'plus' ? { ...a.p, kind: 'side' } : a.p), end: undefined })
      return
    }
    if (a.kind === 'corner') { if (a.plus != null && a.far <= DRAG) onPlan(addPoint(plan, piece.id, a.plus)); else if (a.now && a.now.plan !== plan) onPlan(a.now.plan); return }
    if (a.far <= DRAG) onTap(a.hits, a.adds)
    else if (a.kind === 'box') onPick([...new Set([...picked, ...boxed(plan, level, a.now)])])
    else if (a.now) onPlan(a.now.plan)
  }
  // The wheel, or a pinch on a trackpad.
  const wheel = useRef(null)
  wheel.current = e => { e.preventDefault(); if (view) closer(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), spot(e)) }
  useEffect(() => {
    const el = box.current
    const on = e => wheel.current(e)
    el.addEventListener('wheel', on, { passive: false })
    return () => el.removeEventListener('wheel', on)
  }, [])

  const parts = useMemo(() => shown.items.map(i => {
    const pts = cornersOf(i)
    const f = frameOf(i)
    const [left, right, , d] = (leanOf(i)?.spread || [-f.size[0] / 2, f.size[0] / 2, 0, f.size[1] / 2]).map(v => v * 1000)
    const front = i.outline ? null : [left, right].map(a => [0, 1].map(k => f.mid[k] * 1000 + f.right[k] * a * 0.8 + f.n[k] * d))
    return { item: i, pts, front, area: areaOf(pts), wide: Math.max(...pts.map(p => p[0])) - Math.min(...pts.map(p => p[0])), tall: Math.max(...pts.map(p => p[1])) - Math.min(...pts.map(p => p[1])), mid: nameAt(pts, f.mid.map(v => v * 1000)) }
    // The floor's own things first, then what hangs over them or stands on them.
  }).sort((a, b) => (a.item.z?.[0] ?? 0) - (b.item.z?.[0] ?? 0) || b.area - a.area), [shown])
  const px = view?.mm || 1
  const spots = shown.spots || {}
  return (
    <div className="relative flex-1 min-w-0 min-h-[320px] rounded-xl border overflow-hidden bg-ground">
      <div ref={box} data-testid="designer-plan" className="absolute inset-0 select-none" style={{ touchAction: 'none', cursor: 'grab' }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {view && size && (
          <svg width={size.w} height={size.h} role="img" aria-label="The floor plan from above"
            viewBox={`${view.x - size.w / 2 * px} ${view.y - size.h / 2 * px} ${size.w * px} ${size.h * px}`} style={{ display: 'block' }}>
            {below && (
              <g opacity="0.45">
                {below.rooms.map(r => <polygon key={r.id} points={pointsOf(r.outline)} fill="#ffffff" fillOpacity="0.5" stroke="#1b2026" strokeWidth={px} strokeDasharray={`${4 * px} ${4 * px}`} />)}
              </g>
            )}
            {shown.rooms.map((r, n) => (
              <g key={r.id || n}>
                <polygon points={pointsOf(r.outline)} fill={tint(r.floor)} />
                {(r.zones || []).map((z, k) => <polygon key={k} points={pointsOf(z.outline)} fill={tint(z.floor)} />)}
              </g>
            ))}
            <defs><pattern id="metre" width="1000" height="1000" patternUnits="userSpaceOnUse"><path d="M1000 0H0V1000" fill="none" stroke="#1b2026" strokeOpacity="0.1" strokeWidth={px} /></pattern></defs>
            <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="url(#metre)" />
            {drawing && <image href={drawing.picture} x={slid?.x ?? drawing.x} y={slid?.y ?? drawing.y} width={drawing.wide} height={drawing.deep} preserveAspectRatio="none" style={{ mixBlendMode: 'multiply' }} data-testid="designer-drawing-under" />}
            {drawing && moving && <rect x={slid?.x ?? drawing.x} y={slid?.y ?? drawing.y} width={drawing.wide} height={drawing.deep} fill="none" stroke="#0b6bcb" strokeWidth={3 * px} strokeDasharray={`${10 * px} ${6 * px}`} />}
            {shown.walls.flatMap(w => wallShapes(w, shown.items).map((p, n) => <polygon key={w.id + n} points={pointsOf(p.pts)} fill={w.finish === 'glass' ? '#9fc4d4' : '#4b4f57'} fillOpacity={(p.low > 1200 ? 0.3 : 1) * (drawing ? 0.55 : 1)} />))}
            {below && below.items.filter(i => i.solid !== false && !spans(i)).map(i => <polygon key={i.id} points={pointsOf(cornersOf(i))} fill="none" stroke="#1b2026" strokeOpacity="0.22" strokeWidth={px} strokeDasharray={`${3 * px} ${3 * px}`} />)}
            <g opacity={rooms || draw || moving ? 0.45 : 1}>{parts.map(({ item, pts, front, wide, tall, mid }) => {
              const on = picked.length === 1 && item.id === picked[0]
              const name = item.name || thingOf(item)?.name || ''
              const upright = tall > wide * 1.6 && wide / px < name.length * 7
              const room = (upright ? tall : wide) / px
              const over = item.solid === false && standsOn(item) !== 'top' && !isPlatform(item)
              const named = on || (room > name.length * 7 + 6 && (upright ? wide : tall) / px > 15)
              const cold = item.kind === 'coldRoom' && coldOf(item)
              const drawn = cold && !item.outline && !leanOf(item) && coldRoomOf(item).open
              return (
                <g key={item.id} data-item={item.id}>
                  {isWallPiece(item) ? <WallMarks item={item} px={px} wrong={wrong.has(item.id)} /> : <polygon points={pointsOf(pts)} fill={cold?.freezer ? '#a9cdea' : COLOURS[thingOf(item)?.group] || '#dedbd4'} fillOpacity={tableOf(item) ? 0.15 : over ? 0.45 : 1}
                    stroke={wrong.has(item.id) ? '#b3261e' : '#1b2026'} strokeOpacity={wrong.has(item.id) ? 1 : 0.55} strokeWidth={(wrong.has(item.id) ? 2.5 : 1) * px} strokeDasharray={over ? `${5 * px} ${4 * px}` : undefined} />}
                  {tableOf(item) && (({ seats, table }) => [...seats, table].map((c, k) => <polygon key={'s' + k} points={pointsOf(c.map(p => p.map(v => v * 1000)))} fill={COLOURS[k < seats.length ? 'Seating' : 'Tables']} stroke="#1b2026" strokeOpacity="0.55" strokeWidth={px} />))(tableOf(item))}
                  {spans(item) && <WayMarks item={item} px={px} />}
                  {drawn && <ColdMarks item={item} px={px} />}
                  {shapesFloor(item) && <FloorMarks here={shown} item={item} px={px} />}
                  {front && !drawn && !isWay(item) && !shapesFloor(item) && item.kind !== 'balustrade' && !isWallPiece(item) && <line x1={front[0][0]} y1={front[0][1]} x2={front[1][0]} y2={front[1][1]} stroke="#1b2026" strokeWidth={3 * px} strokeLinecap="round" />}
                  {named && (
                    <text x={mid[0]} y={mid[1]} fontSize={13 * px} fontWeight={on ? 700 : 500} fill="#1b2026" textAnchor="middle" dominantBaseline="central"
                      transform={upright && !on ? `rotate(-90 ${mid[0]} ${mid[1]})` : undefined} stroke="#ffffff" strokeOpacity="0.75" strokeWidth={3 * px} paintOrder="stroke">{name}</text>
                  )}
                  {cold && Math.min(wide, tall) / px > 34 && <text x={mid[0]} y={mid[1] + (named ? (upright && !on ? 0 : 17 * px) : 0)} dx={named && upright && !on ? 17 * px : 0} fontSize={13 * px} fontWeight={500} fill="#1b2026" textAnchor="middle" dominantBaseline="central" stroke="#ffffff" strokeOpacity="0.75" strokeWidth={3 * px} paintOrder="stroke" data-testid="cold-temp">{cold.temp} °C</text>}
                </g>
              )
            })}</g>
            {[['Door', spots.door], ['Collection', spots.collect]].filter(([, p]) => p && p[2] === level).map(([name, p]) => (
              <g key={name}>
                <circle cx={p[0]} cy={p[1]} r={7 * px} fill="#17653a" stroke="#ffffff" strokeWidth={2 * px} />
                <text x={p[0]} y={p[1] + 18 * px} fontSize={13 * px} fill="#17653a" textAnchor="middle" stroke="#ffffff" strokeOpacity="0.85" strokeWidth={3 * px} paintOrder="stroke">{name}</text>
              </g>
            ))}
            {(drag?.lines || []).map((l, n) => (l.x != null
              ? <line key={n} x1={l.x} x2={l.x} y1={y1} y2={y2} stroke="#0b6bcb" strokeWidth={px} />
              : <line key={n} y1={l.y} y2={l.y} x1={x1} x2={x2} stroke="#0b6bcb" strokeWidth={px} />))}
            {rooms && !draw && <RoomMarks here={shown} part={part} px={px} />}
            {draw && draw.length > 0 && (
              <g data-testid="designer-drawing">
                <polyline points={pointsOf(draw)} fill="#0b6bcb" fillOpacity="0.1" stroke="#0b6bcb" strokeWidth={3 * px} />
                {draw.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={(i ? 7 : 12) * px} fill={i ? '#0b6bcb' : '#ffffff'} stroke="#0b6bcb" strokeWidth={3 * px} />)}
                {draw.length > 1 && <Label at={along(draw.at(-2), draw.at(-1), 0.5)} px={px}>{metres(far(draw.at(-2), draw.at(-1)))}</Label>}
              </g>
            )}
            {!rooms && parts.filter(p => picked.includes(p.item.id)).map(({ item, pts }) => <polygon key={item.id} points={pointsOf(pts)} fill="#0b6bcb" fillOpacity={picked.length > 1 ? 0.14 : 0} stroke="#0b6bcb" strokeWidth={3 * px} data-testid="designer-picked" />)}
            {piece && <OutlineMarks outline={edges} px={px} outside testid="designer-piece-corners" />}
            {round && <rect x={Math.min(round[0], round[2])} y={Math.min(round[1], round[3])} width={Math.abs(round[2] - round[0])} height={Math.abs(round[3] - round[1])} fill="#0b6bcb" fillOpacity="0.08" stroke="#0b6bcb" strokeWidth={2 * px} strokeDasharray={`${8 * px} ${5 * px}`} data-testid="designer-box" />}
          </svg>
        )}
      </div>
      {children}
      {!locked && !rooms && !draw && !moving && <Btn aria-pressed={several} className={several ? `absolute left-2 bottom-2 ${pickedCls}` : 'absolute left-2 bottom-2'} onClick={() => onSeveral(!several)} data-testid="designer-pick-several"><BoxSelect className="w-5 h-5" /> Pick several</Btn>}
      <div className="absolute right-2 bottom-2 flex rounded-lg border bg-background" role="group" aria-label="Move the plan">
        <IconBtn icon={Plus} label="Plan closer" onClick={() => closer(1.4)} />
        <IconBtn icon={Minus} label="Plan further away" onClick={() => closer(1 / 1.4)} />
        <IconBtn icon={Maximize} label="The whole floor" onClick={() => setView(whole(size))} />
      </div>
    </div>
  )
}

const Label = ({ at, px, children }) => <text x={at[0]} y={at[1]} fontSize={14 * px} fontWeight={700} fill="#0a4f96" textAnchor="middle" dominantBaseline="central" stroke="#ffffff" strokeWidth={4 * px} paintOrder="stroke">{children}</text>

/** What of the rooms is picked, with a handle at each corner of that room, a + in each side and how long each is. */
function RoomMarks({ here, part, px }) {
  const room = part?.room && here.rooms.find(r => r.id === part.room)
  const wall = part?.kind === 'wall' && here.walls.find(w => w.id === part.wall)
  if (wall) {
    return (
      <g data-testid="designer-part">
        <line x1={wall.line[0][0]} y1={wall.line[0][1]} x2={wall.line[1][0]} y2={wall.line[1][1]} stroke="#0b6bcb" strokeWidth={5 * px} />
        {wall.inner && wall.line.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={11 * px} fill="#ffffff" stroke="#0b6bcb" strokeWidth={3 * px} />)}
        <Label at={along(...wall.line, 0.5)} px={px}>{metres(far(...wall.line))}</Label>
      </g>
    )
  }
  return room ? <OutlineMarks outline={room.outline} part={part} px={px} /> : null
}
/** An outline to change: a handle at each corner, a + in each side and how long it is, written in it or `outside`. `part`: what of it is picked. */
function OutlineMarks({ outline, part = {}, px, outside = false, testid = 'designer-part' }) {
  const sides = sidesOf(outline)
  return (
    <g data-testid={testid}>
      <polygon points={pointsOf(outline)} fill="#0b6bcb" fillOpacity={part.kind === 'room' ? 0.12 : 0.04} stroke="#0b6bcb" strokeWidth={2 * px} />
      {part.kind === 'side' && sides[part.i] && <line x1={sides[part.i][0][0]} y1={sides[part.i][0][1]} x2={sides[part.i][1][0]} y2={sides[part.i][1][1]} stroke="#0b6bcb" strokeWidth={7 * px} strokeLinecap="round" />}
      {sides.map(([a, b], i) => {
        const long = far(a, b)
        if (long / px < 64) return null
        const m = along(a, b, 0.5)
        const n = [-(b[1] - a[1]) / long, (b[0] - a[0]) / long].map(v => (outside ? -v : v))
        return (
          <g key={i}>
            {long / px > HANDLE * 4 && <><circle cx={m[0]} cy={m[1]} r={11 * px} fill="#0b6bcb" /><path d={`M${m[0] - 5 * px} ${m[1]}h${10 * px}M${m[0]} ${m[1] - 5 * px}v${10 * px}`} stroke="#ffffff" strokeWidth={2 * px} /></>}
            <Label at={[m[0] + n[0] * 44 * px, m[1] + n[1] * 22 * px]} px={px}>{metres(long)}</Label>
          </g>
        )
      })}
      {outline.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={(part.kind === 'corner' && part.i === i ? 13 : 10) * px} fill={part.kind === 'corner' && part.i === i ? '#0b6bcb' : '#ffffff'} stroke="#0b6bcb" strokeWidth={3 * px} />)}
    </g>
  )
}
