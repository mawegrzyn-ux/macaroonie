// The shape of a piece of wall in the store designer (panels.jsx has the rest of what is
// picked): its corners on a picture of it, from above or from its front, dragged,
// added, rounded and typed, and its end brought to a wall that leans. The rules are
// shared/scene/piece.js and pieceEdit.js. A drag is told once, at its end, so it is
// one step for Undo. On the plan from above the same corners can be dragged (PlanSheet.jsx).

import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Btn, Field, Note } from '@/components/kit'
import { change } from '@shared/scene/edit.js'
import { fromFront, pointsOf } from '@shared/scene/piece.js'
import { addPoint, bowEdge, dropPoint, fitsOf, flipped, movePoint, roundPoint, setPoints, slantsBy } from '@shared/scene/pieceEdit.js'
import { along, far, sidesOf } from '@shared/scene/shape.js'
import { Dressing } from './finishes'
import { Typed } from './rooms'

const HIGH = 300    // pixels
const ROUND = 40    // pixels kept free round the shape, for a finger on its corners
const HOLD = 24     // half of what a finger needs
const STICK = 9     // how near another corner, or a leaning wall, a corner sticks to it, in pixels
const BLUE = '#0b6bcb'
const NO = 'That makes no shape that can be built: its lines would cross, or a corner would be under the floor. Nothing was changed.'

/** Its corners, to drag: a tap picks one or a side, the + in a side adds one. */
function Corners({ item, slants, part, onPart, onMove, onAdd }) {
  const box = useRef(null)
  const [wide, setWide] = useState(0)
  const [drag, setDrag] = useState(null) // { i, at, view }
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  const up = fromFront(item)
  const saved = pointsOf(item)
  const pts = drag ? saved.map((p, i) => (i === drag.i ? drag.at : p)) : saved
  // What is in the picture stays as large as it was while a finger moves a corner.
  const view = drag?.view || (() => {
    const all = [...saved, ...(up ? [[0, 0]] : [])]
    const [[x1, x2], [y1, y2]] = [0, 1].map(k => [Math.min(...all.map(p => p[k])), Math.max(...all.map(p => p[k]))])
    const mm = Math.max((x2 - x1) / Math.max(40, wide - ROUND * 2), (y2 - y1) / (HIGH - ROUND * 2), 0.5)
    return { mm, mid: [(x1 + x2) / 2, (y1 + y2) / 2] }
  })()
  const way = up ? -1 : 1
  const put = ([x, y]) => [wide / 2 + (x - view.mid[0]) / view.mm, HIGH / 2 + way * (y - view.mid[1]) / view.mm]
  const back = ([px, py]) => [view.mid[0] + (px - wide / 2) * view.mm, view.mid[1] + way * (py - HIGH / 2) * view.mm]
  const line = list => list.map(p => put(p).map(v => v.toFixed(1)).join()).join(' ')
  function stuck(p, i) {
    const reach = STICK * view.mm
    const out = [0, 1].map(k => {
      const near = [...saved.filter((_, n) => n !== i).map(q => q[k]), ...(up && k ? [0] : [])].filter(v => Math.abs(v - p[k]) <= reach).sort((a, b) => Math.abs(a - p[k]) - Math.abs(b - p[k]))[0]
      return near ?? Math.round(p[k] / 10) * 10
    })
    for (const [a, b] of slants) { const x = a[0] + (b[0] - a[0]) * (out[1] - a[1]) / (b[1] - a[1]); if (out[1] >= a[1] && out[1] <= b[1] && Math.abs(x - p[0]) <= reach) out[0] = Math.round(x) }
    return out
  }
  function down(i, e) {
    e.preventDefault()
    e.currentTarget.focus()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ i, at: saved[i], view, from: [e.clientX, e.clientY], far: 0 })
  }
  function move(e) {
    if (!drag) return
    const r = box.current.getBoundingClientRect()
    const gone = Math.max(drag.far, Math.hypot(e.clientX - drag.from[0], e.clientY - drag.from[1]))
    setDrag({ ...drag, far: gone, at: gone < 4 ? saved[drag.i] : stuck(back([e.clientX - r.left, e.clientY - r.top]), drag.i) })
  }
  function lift(e) {
    if (!drag) return
    setDrag(null)
    onPart({ kind: 'point', i: drag.i })
    if (drag.far >= 4 && e.type === 'pointerup') onMove(drag.i, drag.at)
  }
  function key(act, e, i) {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -way], ArrowDown: [0, way] }[e.key]
    if (!by && e.key !== 'Enter' && e.key !== ' ') return
    // The page's own arrows move the whole piece.
    e.preventDefault()
    e.stopPropagation()
    if (!by) act()
    else if (i != null) { const n = e.shiftKey ? 100 : 10; onMove(i, [saved[i][0] + by[0] * n, saved[i][1] + by[1] * n]) }
  }
  const sides = sidesOf(pts)
  return (
    <div ref={box} className="w-full rounded-lg border bg-ground select-none overflow-hidden" style={{ touchAction: 'none' }} data-testid="piece-shape">
      {wide > 0 && (
        <svg width={wide} height={HIGH} role="group" aria-label={up ? 'The wall piece from its front' : 'The wall piece from above'} style={{ display: 'block' }}>
          {up && <line x1={0} x2={wide} y1={put([0, 0])[1]} y2={put([0, 0])[1]} stroke="#1b2026" strokeOpacity="0.55" strokeWidth={2} />}
          {slants.map((s, i) => <line key={i} x1={put(s[0])[0]} y1={put(s[0])[1]} x2={put(s[1])[0]} y2={put(s[1])[1]} stroke="#3f7f99" strokeWidth={3} strokeDasharray="9 6" data-testid="piece-slant" />)}
          <polygon points={line(pts)} fill="#4b4f57" fillOpacity="0.28" stroke="#1b2026" strokeWidth={2} />
          {sides.map(([a, b], i) => {
            const [p, q] = [put(a), put(b)]
            const m = along(p, q, 0.5)
            const on = part?.kind === 'side' && part.i === i
            return (
              <g key={i}>
                {on && <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={BLUE} strokeWidth={6} strokeLinecap="round" />}
                <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke="transparent" strokeWidth={22} role="button" tabIndex={0} aria-label={`Side ${i + 1}`} aria-pressed={on} style={{ cursor: 'pointer', outline: 'none' }} onClick={() => onPart({ kind: 'side', i })} onKeyDown={e => key(() => onPart({ kind: 'side', i }), e)} data-testid={'piece-side-' + i} />
                {far(p, q) > HOLD * 4 && (
                  <g role="button" tabIndex={0} aria-label={`Add a corner in side ${i + 1}`} style={{ cursor: 'pointer', outline: 'none' }} onClick={() => onAdd(i)} onKeyDown={e => key(() => onAdd(i), e)} data-testid={'piece-plus-' + i}>
                    <circle cx={m[0]} cy={m[1]} r={HOLD} fill="transparent" /><circle cx={m[0]} cy={m[1]} r={10} fill={BLUE} />
                    <path d={`M${m[0] - 5} ${m[1]}h10M${m[0]} ${m[1] - 5}v10`} stroke="#fff" strokeWidth={2} />
                  </g>
                )}
              </g>
            )
          })}
          {pts.map((p, i) => {
            const [x, y] = put(p)
            const on = part?.kind === 'point' && part.i === i
            return (
              <g key={i} role="button" tabIndex={0} aria-label={`Corner ${i + 1}`} aria-pressed={on} style={{ cursor: 'move', outline: 'none' }} onPointerDown={e => down(i, e)} onPointerMove={move} onPointerUp={lift} onPointerCancel={lift}
                onKeyDown={e => key(() => onPart({ kind: 'point', i }), e, i)} onFocus={() => !on && !drag && onPart({ kind: 'point', i })} data-testid={'piece-corner-' + i}>
                <circle cx={x} cy={y} r={HOLD} fill="transparent" /><circle cx={x} cy={y} r={on ? 12 : 9} fill={on ? BLUE : '#fff'} stroke={BLUE} strokeWidth={3} />
              </g>
            )
          })}
        </svg>
      )}
    </div>
  )
}

/** What is a piece of wall's own: its shape, what it is fitted to and what it is made of. */
export function PieceShape({ plan, item, onPlan }) {
  const [part, setPart] = useState(null)
  const [no, setNo] = useState(false)
  const { id } = item
  const up = fromFront(item)
  const pts = pointsOf(item)
  const fits = fitsOf(plan, item)
  const now = part && part.i < pts.length ? part : null
  /** A change that couldn't be made says so; true when it was. */
  const tryPut = next => { setNo(next === plan); if (next !== plan) onPlan(next); return next !== plan }
  const [left, back] = [0, 1].map(k => Math.min(...pts.map(p => p[k])))
  const add = i => { if (tryPut(addPoint(plan, id, i))) setPart({ kind: 'point', i: i + 1 }) }
  return (
    <>
      <Field label={up ? 'Its shape, from its front' : 'Its shape, from above'} group hint="Drag a corner. The + in a side adds one. Tap a corner or a side to type its place or curve it.">
        <Corners item={item} slants={up ? slantsBy(plan, item) : []} part={now} onPart={setPart} onMove={(i, to) => tryPut(movePoint(plan, id, i, to))} onAdd={add} />
      </Field>
      {no && <Note testid="piece-no">{NO}</Note>}
      {fits.length > 0 && (
        <Field label="Fit it to the leaning wall" group hint="The dashed line is where that wall is.">
          <div className="flex flex-wrap gap-2">{fits.map(f => <Btn key={f.end} onClick={() => tryPut(setPoints(plan, id, f.pts))} data-testid={'piece-fit-' + f.end}>Fit its {f.end} end</Btn>)}</div>
        </Field>
      )}
      {now?.kind === 'point' && (
        <div className="space-y-4 border-l-4 pl-3" data-testid="piece-corner">
          <p className="text-sm font-semibold">Corner {now.i + 1}</p>
          <div className="grid grid-cols-2 gap-3">
            <Typed key={'a' + now.i} label="From its left end, cm" decimals={1} value={pts[now.i][0] - left} min={-2000} onSet={v => tryPut(movePoint(plan, id, now.i, [v + left, pts[now.i][1]]))} />
            <Typed key={'b' + now.i} label={up ? 'Up from the floor, cm' : 'From its back, cm'} decimals={1} value={up ? pts[now.i][1] : pts[now.i][1] - back} min={up ? 0 : -2000} onSet={v => tryPut(movePoint(plan, id, now.i, [pts[now.i][0], up ? v : v + back]))} />
          </div>
          <Typed label="Round it off, radius in cm" value={200} min={5} act="Round it" onSet={v => { if (tryPut(roundPoint(plan, id, now.i, v))) setPart(null) }} />
          <Btn disabled={pts.length <= 3} onClick={() => { if (tryPut(dropPoint(plan, id, now.i))) setPart(null) }}><Trash2 className="w-4 h-4" /> Take this corner out</Btn>
        </div>
      )}
      {now?.kind === 'side' && (
        <div className="space-y-4 border-l-4 pl-3" data-testid="piece-side">
          <p className="text-sm font-semibold">Side {now.i + 1}, {(far(...sidesOf(pts)[now.i]) / 1000).toFixed(2)} m long</p>
          <Typed label="Curve it, cm at the middle" hint="How far it bows out; under 0, in." value={100} min={-1000} act="Curve" onSet={v => { if (tryPut(bowEdge(plan, id, now.i, v))) setPart(null) }} />
          <Btn onClick={() => add(now.i)}><Plus className="w-4 h-4" /> Add a corner in it</Btn>
        </div>
      )}
      <Btn onClick={() => tryPut(flipped(plan, id))}>Swap its left and right</Btn>
      <Dressing first={item.options} long={item.size[0]} set={options => onPlan(change(plan, id, { options }))} />
      <p className="text-sm">Doors and windows go in plain walls: nothing is cut out of this piece.</p>
    </>
  )
}
