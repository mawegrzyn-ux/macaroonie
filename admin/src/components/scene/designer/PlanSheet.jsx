// The floor from straight above in the store designer (pages/StoreDesigner.jsx):
// a tap picks a thing, a drag moves the one that is picked (a mouse moves any),
// a drag on the floor moves the sheet, two fingers bring it closer. Where a
// thing goes when it is let go is moveTo()'s (shared/scene/edit.js). A drag is
// drawn here and told once, at its end, so it is one step for Undo.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { IconBtn } from '@/components/kit'
import { footprintOf, frameOf } from '@shared/scene/frame.js'
import { boxOf, find, moveTo } from '@shared/scene/edit.js'
import { standsOn, thingOf } from '@shared/scene/things.js'

const DRAG = 6      // a finger that moved less than this tapped
const REACH = 14    // how near a thing a tap still finds it, in pixels
const STICK = 12    // how near a line a thing sticks to it, in pixels
const COLOURS = {
  'Counter and tills': '#f3cfb8', Kiosks: '#cfc8f2', Screens: '#8fa3c4', Cooking: '#f0b9a8', Preparing: '#d3dbe1',
  'Fridges and drinks': '#b9dbe8', 'Washing and bins': '#c3dcd4', Seating: '#e6cfa4', 'Doors, signs and columns': '#d9d4c9',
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
/** A wall as thick as it is, outside the line it is drawn by. */
function wallShape(w) {
  const [[ax, ay], [bx, by]] = [w.line[0], w.line[w.line.length - 1]]
  const long = Math.hypot(bx - ax, by - ay) || 1
  const t = Math.min(500, Math.max(50, w.thick || 100))
  const [nx, ny] = [(by - ay) / long * t, -(bx - ax) / long * t]
  return [[ax, ay], [bx, by], [bx + nx, by + ny], [ax + nx, ay + ny]]
}

export default function PlanSheet({ plan, picked, onPick, onPlan, wrong, middle, locked }) {
  const box = useRef(null)
  const [size, setSize] = useState(null)
  const [view, setView] = useState(null)      // { x, y (the middle, mm), mm: millimetres a pixel }
  const [drag, setDrag] = useState(null)      // { plan, lines } while a thing is being moved
  const shown = drag?.plan || plan

  const [x1, y1, x2, y2] = plan.view
  const whole = s => ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, mm: Math.max((x2 - x1) / (s.w - 24), (y2 - y1) / (s.h - 24)) })
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(100, e.contentRect.width), h: Math.max(100, e.contentRect.height) }))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  // Another floor, or the first size: the whole of it.
  const floor = plan.view.join()
  useEffect(() => { if (size) setView(whole(size)) }, [floor, !!size]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view) middle.current = [view.x, view.y] }, [view, middle])

  const closer = (by, at) => setView(v => {
    const most = whole(size).mm * 1.3
    const mm = Math.max(1, Math.min(most, v.mm / by))
    if (!at) return { ...v, mm }
    // The spot between the fingers stays between them.
    const [dx, dy] = [at[0] - size.w / 2, at[1] - size.h / 2]
    return { x: v.x + dx * (v.mm - mm), y: v.y + dy * (v.mm - mm), mm }
  })
  const spot = e => { const r = box.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const onFloor = ([px, py]) => [view.x + (px - size.w / 2) * view.mm, view.y + (py - size.h / 2) * view.mm]

  /** What is under a spot, the smallest first; the one picked already is last, so a second tap finds the next. */
  function under(p) {
    const hits = plan.items.map(i => { const pts = cornersOf(i); return { id: i.id, far: away(pts, p), area: areaOf(pts) } }).filter(h => h.far <= REACH * view.mm)
    const on = hits.filter(h => h.far === 0)
    return (on.length ? on.sort((a, b) => a.area - b.area) : hits.sort((a, b) => a.far - b.far)).map(h => h.id)
  }

  const fingers = useRef(new Map())
  const act = useRef(null)
  function down(e) {
    if (!view || (e.pointerType === 'mouse' && e.button)) return
    const at = spot(e)
    fingers.current.set(e.pointerId, at)
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (fingers.current.size > 1) { act.current = { kind: 'pinch' }; setDrag(null); return }
    const hits = under(onFloor(at))
    const id = hits.includes(picked) ? picked : e.pointerType === 'mouse' ? hits[0] : null
    act.current = { kind: id && !locked ? 'move' : 'sheet', id, from: at, hits, mid: id ? boxOf(find(plan, id)).mid : null, view, far: 0 }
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
      if (now.length === 2 && before > 0) closer(Math.hypot(now[0][0] - now[1][0], now[0][1] - now[1][1]) / before, [(now[0][0] + now[1][0]) / 2, (now[0][1] + now[1][1]) / 2])
      return
    }
    fingers.current.set(e.pointerId, at)
    const [dx, dy] = [at[0] - a.from[0], at[1] - a.from[1]]
    a.far = Math.max(a.far, Math.hypot(dx, dy))
    if (a.far <= DRAG) return
    if (a.kind === 'sheet') { setView({ ...a.view, x: a.view.x - dx * a.view.mm, y: a.view.y - dy * a.view.mm }); return }
    if (picked !== a.id) onPick(a.id)
    a.now = moveTo(plan, a.id, [a.mid[0] + dx * view.mm, a.mid[1] + dy * view.mm], STICK * view.mm)
    setDrag(a.now)
  }
  function up(e) {
    const a = act.current
    if (!fingers.current.delete(e.pointerId) || fingers.current.size) return
    act.current = null
    setDrag(null)
    if (!a || a.kind === 'pinch' || e.type !== 'pointerup') return
    if (a.far <= DRAG) { const next = a.hits[(a.hits.indexOf(picked) + 1) % a.hits.length]; onPick(next || null) } else if (a.now) onPlan(a.now.plan)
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
    const [w, d] = f.size.map(v => v * 500)
    const front = i.outline ? null : [-1, 1].map(s => [0, 1].map(k => f.mid[k] * 1000 + f.right[k] * w * s * 0.8 + f.n[k] * d))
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
            {shown.rooms.map((r, n) => (
              <g key={r.id || n}>
                <polygon points={pointsOf(r.outline)} fill={FLOORS[r.floor] || FLOORS.stone} />
                {(r.zones || []).map((z, k) => <polygon key={k} points={pointsOf(z.outline)} fill={FLOORS[z.floor] || FLOORS.stone} />)}
              </g>
            ))}
            <defs><pattern id="metre" width="1000" height="1000" patternUnits="userSpaceOnUse"><path d="M1000 0H0V1000" fill="none" stroke="#1b2026" strokeOpacity="0.1" strokeWidth={px} /></pattern></defs>
            <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="url(#metre)" />
            {(shown.walls || []).map((w, n) => <polygon key={w.id || n} points={pointsOf(wallShape(w))} fill={w.finish === 'glass' ? '#9fc4d4' : '#4b4f57'} fillOpacity={(w.z?.[0] ?? 0) > 1200 ? 0.35 : 1} />)}
            {parts.map(({ item, pts, front, wide, tall, mid }) => {
              const on = item.id === picked
              const name = item.name || thingOf(item)?.name || ''
              const upright = tall > wide * 1.6 && wide / px < name.length * 7
              const room = (upright ? tall : wide) / px
              const over = item.solid === false && standsOn(item) !== 'top'
              return (
                <g key={item.id} data-item={item.id}>
                  <polygon points={pointsOf(pts)} fill={COLOURS[thingOf(item)?.group] || '#dedbd4'} fillOpacity={over ? 0.45 : 1}
                    stroke={wrong.has(item.id) ? '#b3261e' : '#1b2026'} strokeOpacity={wrong.has(item.id) ? 1 : 0.55} strokeWidth={(wrong.has(item.id) ? 2.5 : 1) * px} strokeDasharray={over ? `${5 * px} ${4 * px}` : undefined} />
                  {front && <line x1={front[0][0]} y1={front[0][1]} x2={front[1][0]} y2={front[1][1]} stroke="#1b2026" strokeWidth={3 * px} strokeLinecap="round" />}
                  {(on || (room > name.length * 7 + 6 && (upright ? wide : tall) / px > 15)) && (
                    <text x={mid[0]} y={mid[1]} fontSize={13 * px} fontWeight={on ? 700 : 500} fill="#1b2026" textAnchor="middle" dominantBaseline="central"
                      transform={upright && !on ? `rotate(-90 ${mid[0]} ${mid[1]})` : undefined} stroke="#ffffff" strokeOpacity="0.75" strokeWidth={3 * px} paintOrder="stroke">{name}</text>
                  )}
                </g>
              )
            })}
            {[['Door', spots.door], ['Collection', spots.collect]].filter(([, p]) => p).map(([name, p]) => (
              <g key={name}>
                <circle cx={p[0]} cy={p[1]} r={7 * px} fill="#17653a" stroke="#ffffff" strokeWidth={2 * px} />
                <text x={p[0]} y={p[1] + 18 * px} fontSize={13 * px} fill="#17653a" textAnchor="middle" stroke="#ffffff" strokeOpacity="0.85" strokeWidth={3 * px} paintOrder="stroke">{name}</text>
              </g>
            ))}
            {(drag?.lines || []).map((l, n) => (l.x != null
              ? <line key={n} x1={l.x} x2={l.x} y1={y1} y2={y2} stroke="#0b6bcb" strokeWidth={px} />
              : <line key={n} y1={l.y} y2={l.y} x1={x1} x2={x2} stroke="#0b6bcb" strokeWidth={px} />))}
            {parts.filter(p => p.item.id === picked).map(({ item, pts }) => <polygon key={item.id} points={pointsOf(pts)} fill="none" stroke="#0b6bcb" strokeWidth={3 * px} data-testid="designer-picked" />)}
          </svg>
        )}
      </div>
      <div className="absolute right-2 bottom-2 flex rounded-lg border bg-background" role="group" aria-label="Move the plan">
        <IconBtn icon={Plus} label="Plan closer" onClick={() => closer(1.4)} />
        <IconBtn icon={Minus} label="Plan further away" onClick={() => closer(1 / 1.4)} />
        <IconBtn icon={Maximize} label="The whole floor" onClick={() => setView(whole(size))} />
      </div>
    </div>
  )
}
