// The room in 3D beside the store designer's plan (pages/StoreDesigner.jsx):
// the same picture as the live restaurant's (three/world.js), with nobody in it
// and no real screens. It follows the plan a moment after each change, seen
// from where it was. Drag to turn it, tap a thing to pick it.

import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw, RotateCw } from 'lucide-react'
import { Check, IconBtn, Note } from '@/components/kit'
import { placesOf } from '@shared/scene/places.js'
import { makeWorld } from '../three/world.js'

const FOLLOW_MS = 350
const EIGHTH = Math.PI / 4

export default function Room3d({ plan, level, onPick }) {
  const [all, setAll] = useState(false)
  const box = useRef(null)
  const world = useRef(null)
  const wake = useRef(() => {})
  const latest = useRef(plan)
  latest.current = plan
  const [failed, setFailed] = useState(false)
  const shown = useRef(level)
  shown.current = all && plan.levels.length > 1 ? 'all' : level

  useEffect(() => {
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none'
    canvas.setAttribute('aria-hidden', 'true')
    let w
    try { w = makeWorld(canvas, latest.current) } catch (e) { console.warn('No 3D here', e); setFailed(true); return undefined }
    box.current.appendChild(canvas)
    world.current = w
    let [frame, last] = [0, 0]
    const step = t => {
      frame = 0
      const moving = w.move(last ? Math.min(0.25, (t - last) / 1000) : 0.016)
      last = moving ? t : 0
      w.draw(0)
      if (moving) frame = requestAnimationFrame(step)
    }
    wake.current = () => { if (!frame) frame = requestAnimationFrame(step) }
    const ro = new ResizeObserver(([e]) => { w.resize(Math.floor(e.contentRect.width), Math.floor(e.contentRect.height)); wake.current() })
    ro.observe(box.current)
    return () => { cancelAnimationFrame(frame); ro.disconnect(); wake.current = () => {}; world.current = null; w.dispose(); canvas.remove() }
  }, [])

  const drawn = useRef(null)
  useEffect(() => {
    if (!world.current) return undefined
    const draw = () => {
      if (drawn.current) world.current?.setPlan(plan)
      world.current?.setLevel(shown.current)
      drawn.current = plan
      // Every screen lit: which device is where is the live page's.
      world.current?.show(new Set(), new Set(placesOf(plan).map(p => p.place)))
      wake.current()
    }
    if (!drawn.current) { draw(); return undefined }
    const t = setTimeout(draw, FOLLOW_MS)
    return () => clearTimeout(t)
  }, [plan])

  const many = plan.levels.length > 1
  useEffect(() => { world.current?.setLevel(all && many ? 'all' : level); wake.current() }, [level, all, many])

  const turn = (by, down = 0) => { world.current?.turnBy(by, down); wake.current() }
  const closer = by => { world.current?.closer(by); wake.current() }
  const finger = useRef(null)
  const down = e => { finger.current = { x: e.clientX, y: e.clientY, far: 0 }; e.currentTarget.setPointerCapture?.(e.pointerId) }
  const drag = e => {
    const f = finger.current
    if (!f) return
    f.far += Math.abs(e.clientX - f.x) + Math.abs(e.clientY - f.y)
    // On a touch screen up and down scrolls the page.
    if (f.far > 8) turn((f.x - e.clientX) * 0.007, e.pointerType === 'mouse' ? (e.clientY - f.y) * 0.006 : 0)
    Object.assign(f, { x: e.clientX, y: e.clientY })
  }
  const up = e => {
    const f = finger.current
    finger.current = null
    if (!f || f.far > 8 || e.type !== 'pointerup') return
    const r = box.current.getBoundingClientRect()
    onPick(world.current?.pick(e.clientX - r.left, e.clientY - r.top)?.item || null)
  }
  return (
    <div className="relative shrink-0 rounded-xl overflow-hidden bg-black aspect-[4/3]" data-testid="designer-3d">
      <div ref={box} role="img" aria-label="The room in 3D" onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up}
        className="absolute inset-0" style={{ touchAction: 'pan-y', cursor: 'grab' }} />
      {failed && <Note className="absolute left-3 bottom-3">This browser can&apos;t draw the room in 3D. The plan works without it.</Note>}
      {!failed && many && <div className="absolute left-2 top-2 rounded-lg border bg-background px-3"><Check checked={all} onChange={setAll} label="All levels" testid="designer-3d-all" /></div>}
      {!failed && (
        <div className="absolute left-2 bottom-2 flex rounded-lg border bg-background" role="group" aria-label="Move the view">
          <IconBtn icon={RotateCw} label="Turn the room left" onClick={() => turn(-EIGHTH)} />
          <IconBtn icon={RotateCcw} label="Turn the room right" onClick={() => turn(EIGHTH)} />
          <IconBtn icon={Plus} label="Room closer" onClick={() => closer(1.35)} />
          <IconBtn icon={Minus} label="Room further away" onClick={() => closer(1 / 1.35)} />
        </div>
      )}
    </div>
  )
}
