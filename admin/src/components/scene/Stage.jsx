// The live restaurant's picture (docs/RESTAURANT_SCENE.md): the floor plan as a
// 3D room (three/world.js) with the real screens showing through it.
//
//   the real screens (HTML, frames)  <  the room (a canvas with a hole at each)  <  order numbers
//
// A canvas stands in front of the real pages and leaves a hole where each
// screen is, so whatever is in front of a screen hides it, from any side.
// A device switched on here (Seat.jsx) is laid the same way, and brought to the
// front of everything, large, to be used: the same frame, only moved.
// Drag sideways to turn, pinch to come closer; the buttons do the same. Up and
// down still scrolls the page. It draws only while something moves.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw, RotateCw } from 'lucide-react'
import { IconBtn, Note } from '@/components/kit'
import { makeWalk } from '@shared/scene/walk.js'
import { makeCast } from '@shared/scene/people.js'
import { Board, KITCHEN_SIZE, KitchenScreen, useBoardNow } from './live'
import { SEAT_WIDE, SeatFrame } from './Seat'
import { makeWorld } from './three/world.js'

const REST_MS = 80 // between two frames while nobody walks
const RESTS_MS = 120_000 // and for how long
const FRAME_MS = 32
const REACH = 26 // how far from a screen, in page pixels, a tap still finds it
const DRAG = 8 // a finger that moved less than this tapped
const EIGHTH = Math.PI / 4
// Pages are stacked by how near they are, up to 1000; then the picture, the order numbers, and the device in use.
const [GLASS, TAGS, FRONT] = [2000, 2001, 2002]
const EDGE = 12

const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** A page laid behind the picture where a screen is: whole and centred, black round it. The picture places it (place() below). */
function Laid({ slot, w, h, keep, front = null, children }) {
  const s = Math.min(slot.wide / w, slot.tall / h)
  const [bw, bh] = [slot.wide / s, slot.tall / s]
  const box = useRef(null)
  const { key } = slot
  // Kept before what is in front is told: put away again, it goes back to its place.
  useLayoutEffect(() => { keep.current(key, box.current, bw, bh); return () => keep.current(key, null) }, [keep, key, bw, bh])
  useLayoutEffect(() => { keep.front(key, front) }, [keep, key, bw, bh, front])
  return (
    <div aria-hidden={!front} ref={box} style={{ position: 'absolute', left: 0, top: 0, width: bw, height: bh, transformOrigin: '0 0', background: '#000', pointerEvents: 'none', visibility: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: bw, height: bh, transformOrigin: '0 0' }}>
        <div style={{ position: 'absolute', left: (bw - w) / 2, top: (bh - h) / 2, width: w, height: h }}>{children}</div>
      </div>
    </div>
  )
}

function LaidBoard({ data, ...at }) {
  const now = useBoardNow(data.config)
  if (!now) return null
  return <Laid {...at} w={now.design?.width || 1920} h={now.design?.height || 1080}><Board {...data} design={now.design} from={now.from} /></Laid>
}

const middle = s => s.o.map((v, i) => v + (s.u[i] + s.v[i]) / 2)

export default function Stage({ plan, orders, taken, asking, shown, on, kitchenLink, look, using, onPick }) {
  const host = useRef(null)
  const glass = useRef(null)
  const tags = useRef(null)
  const world = useRef(null)
  const pages = useRef(new Map())   // the laid pages: place -> { el, w, h }
  const wake = useRef(() => {})     // draws again, now that something changed
  const [size, setSize] = useState(null)
  const [slots, setSlots] = useState([])
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState(0)

  useEffect(() => {
    const measure = () => setSize(old => {
      const w = Math.floor(host.current.clientWidth)
      // What the window has left under the page's opening, and never a strip.
      const h = Math.max(440, Math.min(w, Math.floor(window.innerHeight - 190)))
      return old?.w === w && old?.h === h ? old : { w, h }
    })
    const ro = new ResizeObserver(measure)
    ro.observe(host.current)
    window.addEventListener('resize', measure)
    return () => { ro.disconnect(); window.removeEventListener('resize', measure) }
  }, [])

  const cast = useMemo(() => makeCast(plan, makeWalk(plan), { accent: plan.accent }), [plan])
  // The orders first: whoever has been served goes on as their order's guest.
  useEffect(() => { if (orders) { cast.orders(orders); cast.asking(asking); wake.current() } }, [cast, orders, asking])
  useEffect(() => { cast.taken(taken); wake.current() }, [cast, taken])

  // The room, and the loop that draws it while something in it moves.
  useEffect(() => {
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none'
    canvas.setAttribute('aria-hidden', 'true')
    let w
    try { w = makeWorld(canvas, plan) } catch (e) { console.warn('No 3D here', e); setFailed(true); return undefined }
    setFailed(false)
    glass.current.appendChild(canvas)
    world.current = w
    setSlots(w.slots)
    const holder = tags.current
    const labels = new Map()
    let [frame, last, drawn, ready, ahead, rest, until] = [0, 0, false, false, 0, 0, 0]

    function place() {
      const sharp = window.devicePixelRatio || 1
      for (const s of w.slots) {
        const page = pages.current.get(s.key)
        if (!page) continue
        if (page.front) {
          const { left, top, size } = page.front
          page.size = size
          Object.assign(page.el.style, { visibility: 'visible', zIndex: String(FRONT), width: page.w * size + 'px', height: page.h * size + 'px', transform: `translate(${left}px, ${top}px)` })
          page.el.firstChild.style.transform = `scale(${size})`
          continue
        }
        page.el.style.visibility = s.seen ? 'visible' : 'hidden'
        if (!s.seen) continue
        // Drawn at about the size it is seen, in steps: a big page squeezed into a small screen turns grainy.
        const size = Math.min(1, 2 ** (Math.ceil(Math.log2(Math.max(0.02, w.lengthOf(s) * sharp / page.w)) * 2) / 2))
        if (page.size !== size) {
          page.size = size
          page.el.style.width = page.w * size + 'px'
          page.el.style.height = page.h * size + 'px'
          page.el.firstChild.style.transform = `scale(${size})`
        }
        page.el.style.transform = `matrix3d(${w.matrixFor(s, page.w * size, page.h * size).map(n => +n.toFixed(9)).join(',')})`
        page.el.style.zIndex = String(1000 - Math.round(w.distanceTo(s) * 10))
      }
    }
    function numbers() {
      const here = new Set()
      for (const p of cast.people) {
        if (p.hidden || p.role !== 'guest' || (p.asks ? p.leaving : !p.paid || !p.number)) continue
        here.add(p.id)
        let el = labels.get(p.id)
        if (!el) {
          el = document.createElement('div')
          el.className = 'scene-ticket'
          el.textContent = p.asks ? 'Wants to order' : p.number
          el.dataset.testid = 'scene-ticket'
          holder.appendChild(el)
          labels.set(p.id, el)
        }
        el.dataset.ready = p.ready ? 'yes' : p.asks ? 'asks' : ''
        const [x, y] = w.project([p.pos[0], p.pos[1], 1.92])
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`
      }
      for (const [id, el] of labels) if (!here.has(id)) { el.remove(); labels.delete(id) }
    }
    function step(t) {
      frame = 0
      if (!ready) return
      if (last && t - last < FRAME_MS - 6) { frame = requestAnimationFrame(step); return }
      const gap = last ? t - last : 0
      const dt = Math.min(0.25, gap / 1000)
      last = t
      const calm = still()
      const moving = w.move(calm ? 10 : dt || 0.016)
      // With motion turned down nobody is seen walking: they are simply where they were going.
      if (calm) for (let i = 0; i < 40; i += 1) cast.tick(0.25)
      else cast.tick(dt)
      w.cast(cast.people, cast.clock, calm ? 0 : dt)
      w.draw(drawn ? gap : 0)
      place()
      numbers()
      drawn = true
      ahead = Math.max(0, ahead - 1)
      if (!calm && (moving || cast.busy || ahead)) { until = t + RESTS_MS; frame = requestAnimationFrame(step) }
      // Nobody goes anywhere: those standing still breathe and look round, on fewer frames, and after a while not at all.
      else if (!calm && t < until && !w.slow) { drawn = false; rest = setTimeout(() => { if (!frame) frame = requestAnimationFrame(step) }, REST_MS) }
      else { last = 0; drawn = false }
    }
    // A few frames more than asked: a page laid just now has its size in the next one.
    const start = () => { ahead = 3; clearTimeout(rest); if (!frame) frame = requestAnimationFrame(step) }
    wake.current = start
    w.start = (wide, tall) => { ready = true; w.resize(wide, tall); start() }
    const lost = e => { e.preventDefault(); ready = false }
    const back = () => setAgain(n => n + 1)
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', back)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(rest)
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', back)
      wake.current = () => {}
      world.current = null
      for (const el of labels.values()) el.remove()
      w.dispose()
      canvas.remove()
    }
  }, [plan, cast, again])

  useEffect(() => { if (size?.w && world.current) world.current.start(size.w, size.h) }, [size, slots])
  useEffect(() => {
    const live = new Set(Object.keys(shown).filter(k => (shown[k].seat || (shown[k].kitchen ? kitchenLink : shown[k].board))))
    world.current?.show(live, on)
    wake.current()
  }, [shown, on, kitchenLink, slots])
  useEffect(() => { world.current?.lookAt(look?.at || null); wake.current() }, [look, slots])

  const keep = useRef((key, el, w, h) => {
    if (el) pages.current.set(key, { el, w, h })
    else pages.current.delete(key)
    wake.current()
  })
  keep.front = (key, front) => {
    const page = pages.current.get(key)
    if (page) page.front = front
    wake.current()
  }
  // The device in use, as large as the picture takes under the page's own card, or beside it.
  const front = useMemo(() => {
    const slot = using && size && slots.find(s => s.key === using.place)
    const takes = slot && shown[using.place]?.seat && shown[using.place].takes
    if (!takes) return null
    const [w, h] = [SEAT_WIDE[takes], SEAT_WIDE[takes] * slot.tall / slot.wide]
    const [wide, tall] = [size.w - using.beside, size.h - using.above]
    const fit = Math.min((wide - 2 * EDGE) / w, (tall - 2 * EDGE) / h)
    return { left: Math.round((wide - w * fit) / 2), top: using.above + EDGE, size: fit }
  }, [using, size, slots, shown])
  const turn = by => { world.current?.turnBy(by); wake.current() }
  const closer = by => { world.current?.closer(by); wake.current() }

  // One finger sideways turns, two bring it closer, a tap picks.
  const fingers = useRef(new Map())
  const moved = useRef(0)
  function down(e) {
    if (e.pointerType === 'mouse' && e.button) return
    if (!fingers.current.size) moved.current = 0
    fingers.current.set(e.pointerId, [e.clientX, e.clientY])
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const spread = () => { const [a, b] = [...fingers.current.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) }
  function drag(e) {
    const was = fingers.current.get(e.pointerId)
    if (!was) return
    const two = fingers.current.size === 2
    const before = two ? spread() : 0
    fingers.current.set(e.pointerId, [e.clientX, e.clientY])
    moved.current += Math.abs(e.clientX - was[0]) + Math.abs(e.clientY - was[1])
    if (two) { if (before) closer(spread() / before) } else if (moved.current > DRAG) turn((was[0] - e.clientX) * 0.007)
  }
  function up(e) {
    const tapped = fingers.current.delete(e.pointerId) && !fingers.current.size && moved.current <= DRAG
    if (tapped && e.type === 'pointerup') tap(e)
  }
  // Ctrl and the wheel is a pinch on a trackpad; the wheel alone scrolls the page.
  useEffect(() => {
    const el = host.current
    const wheel = e => { if (e.ctrlKey) { e.preventDefault(); closer(Math.exp(-e.deltaY * 0.01)) } }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  function tap(e) {
    const w = world.current
    if (!w) return
    const r = host.current.getBoundingClientRect()
    const [x, y] = [e.clientX - r.left, e.clientY - r.top]
    const hit = w.pick(x, y)
    const person = cast.people.find(p => {
      if (p.hidden || p.role !== 'guest') return false
      const [[px, foot], [, head]] = [w.project([...p.pos, 0]), w.project([...p.pos, 1.8])]
      return Math.abs(x - px) < 24 && y < foot + 8 && y > head - 30
    })
    if (person && !hit?.screen) return onPick(person.asks ? { asks: person.id.slice(4) } : { order: person.id })
    if (hit?.screen) return onPick({ screen: hit.screen })
    // A tap close to a screen means the screen: they are small in the picture.
    let best = null
    for (const s of w.slots.filter(v => v.seen)) {
      const [cx, cy] = w.project(middle(s))
      const d = Math.hypot(cx - x, cy - y)
      if (d < REACH && (!best || d < best.d)) best = { d, key: s.key }
    }
    if (best) return onPick({ screen: best.key })
    onPick(hit ? { item: hit.item } : null)
  }

  return (
    <div>
      <div ref={host} className="own-look scene-stage" data-testid="scene-stage" style={{ height: failed ? 440 : size?.h || 440 }}>
        {failed && <Note testid="scene-no-3d" className="absolute left-3 bottom-3 z-[5]">This browser can&apos;t draw the restaurant in 3D. Its screens are in the list below.</Note>}
        <div style={{ position: 'absolute', inset: 0 }}>
          {slots.map(slot => {
            const there = shown[slot.key]
            if (!there) return null
            if (there.seat) {
              const [w, h] = [SEAT_WIDE[there.takes], SEAT_WIDE[there.takes] * slot.tall / slot.wide]
              const mine = using?.place === slot.key ? front : null
              return <Laid key={slot.key} slot={slot} keep={keep} w={w} h={h} front={mine}><SeatFrame url={there.seat} name={there.name} w={w} h={h} front={!!mine} onCode={there.onCode} /></Laid>
            }
            if (there.kitchen) return kitchenLink ? <Laid key={slot.key} slot={slot} keep={keep} {...KITCHEN_SIZE}><KitchenScreen link={kitchenLink} id={there.id} name={there.name} /></Laid> : null
            return there.board ? <LaidBoard key={slot.key} slot={slot} keep={keep} data={there.board} /> : null
          })}
        </div>
        <div ref={glass} data-testid="scene-picture" role="img" aria-label="The restaurant seen from above, with its screens and the people in it. Every screen is also in the list below."
          onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up}
          style={{ position: 'absolute', inset: 0, zIndex: GLASS, touchAction: 'pan-y', cursor: 'grab' }} />
        <div ref={tags} aria-hidden style={{ position: 'absolute', inset: 0, zIndex: TAGS, pointerEvents: 'none', background: front ? 'rgba(0, 0, 0, .55)' : undefined }} />
        <style>{`
          .scene-stage { position: relative; background: #15131a; border-radius: 14px; overflow: hidden; isolation: isolate; }
          .scene-ticket { position: absolute; left: 0; top: 0; background: #fffaf0; color: #23242f; font: 800 14px/1 ui-sans-serif, system-ui, sans-serif; padding: 5px 8px;
            border-radius: 8px; box-shadow: 0 2px 6px rgba(0, 0, 0, .5); white-space: nowrap; }
          .scene-ticket[data-ready="yes"] { background: #7ddb9a; }
          .scene-ticket[data-ready="asks"] { background: #ffd36b; font-size: 13px; }
        `}</style>
      </div>
      {!failed && !front && (
        <div className="absolute left-3 bottom-3 z-[5] flex gap-1 rounded-xl border bg-background shadow-lg p-1" role="group" aria-label="Move the view" data-testid="scene-view">
          <IconBtn icon={RotateCw} label="Turn left" onClick={() => turn(-EIGHTH)} />
          <IconBtn icon={RotateCcw} label="Turn right" onClick={() => turn(EIGHTH)} />
          <IconBtn icon={Plus} label="Closer" onClick={() => closer(1.35)} />
          <IconBtn icon={Minus} label="Further away" onClick={() => closer(1 / 1.35)} />
        </div>
      )}
    </div>
  )
}
