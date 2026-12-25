// The restaurant scene's picture (docs/RESTAURANT_SCENE.md): the floor drawn
// once as pixel art, the real screens laid on its walls, and over them the
// people, with whatever part of the picture stands in front of a screen.
//
//   the floor (canvas)  <  the real screens (HTML, frames)  <  what covers them and the people (canvas)
//
// The page draws at 3 screen pixels to one of the picture's (2 on a narrow
// page), always whole, so the pixels stay square. The real screens are laid
// on with a CSS matrix: they stay sharp when the picture is brought closer.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { buildScene, coverOf, itemAt } from '@shared/scene/build.js'
import { makeCanvas, screenMatrix, toRgba } from '@shared/scene/iso.js'
import { makeWalk } from '@shared/scene/walk.js'
import { drawPeople, makeCast } from '@shared/scene/people.js'
import { Board, KITCHEN_SIZE, KitchenScreen, useBoardNow } from './live'

const STEP_MS = 80 // people move 12 times a second, as pixel people do
const CLOSER = 2
const REACH = 26 // how far from a screen, in page pixels, a tap still finds it

const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Lays a w x h box on a screen of the picture, whole and centred, the rest of the screen black. */
function Laid({ view, slot, zoom, w, h, children }) {
  const s = Math.min(slot.wide / w, slot.tall / h)
  const [a, b] = [(slot.wide - w * s) / 2 / slot.wide, (slot.tall - h * s) / 2 / slot.tall]
  const o = slot.o.map((v, i) => v + slot.u[i] * a + slot.v[i] * b)
  const m = screenMatrix(view, { o, u: slot.u.map(v => v * (1 - 2 * a)), v: slot.v.map(v => v * (1 - 2 * b)) }, w, h)
  return (
    <div aria-hidden style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, transformOrigin: '0 0', transform: `matrix(${m.map(n => n * zoom).join(',')})`, pointerEvents: 'none' }}>
      {children}
    </div>
  )
}

function LaidBoard({ data, ...at }) {
  const now = useBoardNow(data.config)
  if (!now) return null
  return <Laid {...at} w={now.design?.width || 1920} h={now.design?.height || 1080}><Board {...data} design={now.design} from={now.from} /></Laid>
}

export default function Stage({ plan, orders, shown, kitchenLink, look, onPick }) {
  const host = useRef(null)
  const floor = useRef(null)
  const over = useRef(null)
  const tags = useRef(null)
  const [wide, setWide] = useState(0)
  const [tall, setTall] = useState(0)
  useLayoutEffect(() => {
    // What the window has left under the page's opening.
    const height = () => setTall(Math.floor(window.innerHeight - host.current.getBoundingClientRect().top - 16))
    const ro = new ResizeObserver(([e]) => setWide(Math.floor(e.contentRect.width)))
    ro.observe(host.current)
    height()
    window.addEventListener('resize', height)
    return () => { ro.disconnect(); window.removeEventListener('resize', height) }
  }, [])

  // As big as fits the width and the window's height, in whole steps so the pixels stay square.
  const [zoom, a] = useMemo(() => {
    if (!wide) return [3, 0]
    const [x1, y1, x2, y2] = plan.view
    const span = (x2 - x1 + y2 - y1) / 1000
    const fit = z => Math.floor(Math.min(((wide / z) - 20) / span, ((Math.max(420, tall) / z) - 20) / (span / 2 + (plan.high || 3) * 1.225)))
    return fit(3) >= 14 ? [3, Math.min(26, fit(3))] : [2, Math.max(8, Math.min(26, fit(2)))]
  }, [plan, wide, tall])
  const scene = useMemo(() => (a ? buildScene(plan, { a }) : null), [plan, a])
  const cast = useMemo(() => makeCast(plan, makeWalk(plan), { accent: plan.accent }), [plan])
  const live = useRef(cast)
  live.current = cast

  useEffect(() => { if (orders) cast.orders(orders) }, [cast, orders])

  const laid = useMemo(() => (scene ? scene.screens.filter(s => s.seen && shown[s.key]).sort((p, q) => scene.view.near(...p.o) - scene.view.near(...q.o)) : []), [scene, shown])
  const cover = useMemo(() => (scene ? coverOf(scene, laid) : null), [scene, laid])

  useEffect(() => {
    if (!scene) return
    const { w, h } = scene.view
    floor.current.getContext('2d').putImageData(new ImageData(toRgba(scene.canvas), w, h), 0, 0)
  }, [scene])

  // The people. One frame every STEP_MS while the page is on show.
  useEffect(() => {
    if (!scene) return undefined
    const { w, h } = scene.view
    const crowd = makeCanvas(scene.view)
    const image = new ImageData(w, h)
    const ctx = over.current.getContext('2d')
    let frame = 0
    let last = 0
    const labels = new Map()
    const holder = tags.current
    const draw = t => {
      frame = requestAnimationFrame(draw)
      if (t - last < (still() ? 1000 : STEP_MS)) return
      const dt = Math.min(1, (t - last) / 1000)
      last = t
      const people = live.current
      // With motion turned down nobody is seen walking: they are simply where they were going.
      if (still()) for (let i = 0; i < 40; i += 1) people.tick(0.25)
      else people.tick(dt)
      drawPeople(crowd, scene, people.people, people.clock)
      image.data.set(cover)
      const px = image.data
      const { color } = crowd
      for (let i = 0; i < color.length; i += 1) {
        const c = color[i]
        if (c < 0) continue
        px[i * 4] = c >> 16; px[i * 4 + 1] = (c >> 8) & 255; px[i * 4 + 2] = c & 255; px[i * 4 + 3] = 255
      }
      ctx.putImageData(image, 0, 0)
      // Each guest's order number, over their head.
      const here = new Set()
      for (const p of people.people) {
        if (p.role !== 'guest' || !p.paid || !p.number) continue
        here.add(p.id)
        let el = labels.get(p.id)
        if (!el) {
          el = document.createElement('div')
          el.className = 'scene-ticket'
          el.textContent = p.number
          el.dataset.testid = 'scene-ticket'
          holder.appendChild(el)
          labels.set(p.id, el)
        }
        el.dataset.ready = p.ready ? 'yes' : ''
        const [x, y] = scene.view.at(p.pos[0], p.pos[1], 1.78)
        el.style.transform = `translate(${Math.round(x) * zoom}px, ${Math.round(y) * zoom}px) translate(-50%, -100%)`
      }
      for (const [id, el] of labels) if (!here.has(id)) { el.remove(); labels.delete(id) }
    }
    frame = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(frame); for (const el of labels.values()) el.remove() }
  }, [scene, cover, zoom])

  const size = scene ? { width: scene.view.w * zoom, height: scene.view.h * zoom } : { width: '100%', height: 480 }
  // Closer: the picture grows about the place looked at, which comes to the middle.
  const by = look ? CLOSER : 1
  const spot = scene ? (look ? scene.view.at(look.at[0] / 1000, look.at[1] / 1000, 0.9).map(v => v * zoom * by) : [size.width / 2, size.height / 2]) : [0, 0]
  const put = (i, room, full) => (full <= room ? (room - full) / 2 : Math.max(room - full, Math.min(0, room / 2 - spot[i])))
  const shift = scene ? [put(0, wide, size.width * by), put(1, size.height, size.height * by)].map(Math.round) : [0, 0]

  function tap(e) {
    const r = over.current.getBoundingClientRect()
    const scale = r.width / scene.view.w
    const [px, py] = [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale]
    const person = live.current.people.find(p => {
      const [x, y] = scene.view.at(p.pos[0], p.pos[1], 0.85)
      return p.role === 'guest' && Math.abs(px - x) < Math.max(6, 24 / scale) && Math.abs(py - y) < scene.view.a * 1.1
    })
    const item = itemAt(scene, px, py)
    if (person && !item?.screen) return onPick({ order: person.id })
    if (item?.screen) return onPick({ screen: item.screen })
    // A tap close to a screen means the screen: they are small on the picture.
    let best = null
    for (const s of scene.screens.filter(x => x.seen)) {
      const [cx, cy] = scene.view.at(...s.o.map((v, i) => v + (s.u[i] + s.v[i]) / 2))
      const d = Math.hypot(cx - px, cy - py) * scale
      if (d < REACH && (!best || d < best.d)) best = { d, key: s.key }
    }
    if (best) return onPick({ screen: best.key })
    onPick(item ? { item: item.id } : null)
  }

  return (
    <div ref={host} className="own-look scene-stage" data-testid="scene-stage">
      <div style={{ position: 'relative', height: size.height }}>
        <div className="scene-near" data-close={look ? 'yes' : undefined} style={{ position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', transform: `translate(${shift[0]}px, ${shift[1]}px) scale(${by})` }}>
          <canvas ref={floor} width={scene?.view.w || 1} height={scene?.view.h || 1} style={{ ...size, position: 'absolute', left: 0, top: 0, imageRendering: 'pixelated' }} />
          {scene && laid.map(s => {
            const on = shown[s.key]
            const at = { view: scene.view, slot: s, zoom }
            if (on.kitchen) return kitchenLink ? <Laid key={s.key} {...at} {...KITCHEN_SIZE}><KitchenScreen link={kitchenLink} id={on.id} name={on.name} /></Laid> : null
            return on.board ? <LaidBoard key={s.key} {...at} data={on.board} /> : null
          })}
          <canvas ref={over} width={scene?.view.w || 1} height={scene?.view.h || 1} onClick={scene ? tap : undefined} data-testid="scene-picture"
            role="img" aria-label="The restaurant, drawn from above, with its screens and the people in it. Every screen is also in the list below."
            style={{ ...size, position: 'absolute', left: 0, top: 0, imageRendering: 'pixelated', cursor: 'pointer', touchAction: 'manipulation' }} />
          <div ref={tags} aria-hidden style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }} />
        </div>
      </div>
      <style>{`
        .scene-stage { background: #39405c; border-radius: 14px; overflow: hidden; }
        .scene-near { transition: transform .45s cubic-bezier(.3, 0, .1, 1); }
        .scene-ticket { position: absolute; left: 0; top: 0; background: #fffaf0; color: #23242f; font: 800 14px/1 ui-sans-serif, system-ui, sans-serif; padding: 4px 6px;
          box-shadow: 0 3px 0 #23242f, 0 -3px 0 #23242f, 3px 0 0 #23242f, -3px 0 0 #23242f; white-space: nowrap; }
        .scene-ticket[data-ready="yes"] { background: #7ddb9a; }
        .scene-near[data-close] .scene-ticket { font-size: 9px; padding: 3px 4px; box-shadow: 0 2px 0 #23242f, 0 -2px 0 #23242f, 2px 0 0 #23242f, -2px 0 0 #23242f; }
        @media (prefers-reduced-motion: reduce) { .scene-near { transition: none; } }
      `}</style>
    </div>
  )
}
