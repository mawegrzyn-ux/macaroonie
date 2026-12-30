// Moving the view of the live restaurant by hand (docs/RESTAURANT_SCENE.md 11):
// fingers, mouse, wheel and keys, the buttons on the picture, and the stick to
// walk with on a touch screen. What each does to the camera is shared/scene/camera.js.
//
//   one finger or the left button   turn, and tilt (on a touch page up and down
//                                   still scrolls, but for full screen and inside)
//   two fingers                     closer, turn and slide
//   the right button, or Shift      slide
//   the wheel                       closer, once the picture has been clicked
//   twice quickly                   go to that spot
//   the Up and Down buttons, Q and E   straight up and down, for as long as they are held
//   keys, while the picture has them: WASD, arrows, + and -, Home

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, BrickWall, ChevronsDown, ChevronsUp, Footprints, Home, Maximize, Minimize, Minus, Plus, RotateCcw, RotateCw } from 'lucide-react'
import { Btn, IconBtn, Segmented } from '@/components/kit'

const DRAG = 8 // a finger that moved less than this tapped
const TWICE_MS = 320
const PER_PIXEL = 0.007 // radians
const EIGHTH = Math.PI / 4
const TENTH = Math.PI / 10
const ZOOM = 1.35
const WALLS = 'scene_walls' // whether every wall is shown, kept in this browser
const HOLD_MS = 250 // a button held longer keeps going
const GOES = { w: ['on', 1], s: ['on', -1], a: ['side', -1], d: ['side', 1], arrowup: ['on', 1], arrowdown: ['on', -1], arrowleft: ['side', -1], arrowright: ['side', 1], e: ['up', 1], q: ['up', -1] }

/** `world` and `wake`: refs to the picture and to draw it again. onTap(e): a tap that moved nothing. */
export function useView({ host, world, wake, full, onFull, onTap }) {
  const [inside, setInside] = useState(false)
  const [walls, setWalls] = useState(() => { try { return localStorage.getItem(WALLS) === 'all' } catch { return false } })
  const showsWalls = useRef(walls)
  const fingers = useRef(new Map())
  const moved = useRef(0)
  const grabs = useRef(false)       // the right button, or Shift: slides
  const last = useRef({ t: 0 })     // the tap before, for two in a row
  const mine = useRef(false)        // the wheel is the picture's: it was clicked
  const held = useRef(new Set())

  const cam = useCallback(change => { const c = world.current?.cam; if (c) { change(c); wake.current() } }, [world, wake])
  const at = useCallback((x, y) => { const r = host.current.getBoundingClientRect(); return world.current.spot(x - r.left, y - r.top) }, [host, world])
  const walk = useCallback(on => { cam(c => c.walkIn(on)); held.current.clear(); setInside(on); host.current?.focus({ preventScroll: true }) }, [cam, host])
  const allWalls = useCallback(on => {
    showsWalls.current = on
    setWalls(on)
    try { localStorage.setItem(WALLS, on ? 'all' : 'some') } catch { /* it lasts as long as the page */ }
    world.current?.showWalls(on)
    wake.current()
  }, [world, wake])
  const reset = useCallback(() => { cam(c => c.reset()); held.current.clear(); setInside(false) }, [cam])

  function down(e) {
    if (e.button === 1) e.preventDefault()
    if (!fingers.current.size) { moved.current = 0; grabs.current = e.button === 2 || e.button === 1 || e.shiftKey }
    fingers.current.set(e.pointerId, [e.clientX, e.clientY])
    e.currentTarget.setPointerCapture?.(e.pointerId)
    mine.current = true
    host.current.focus({ preventScroll: true })
  }
  const pair = () => { const [[ax, ay], [bx, by]] = [...fingers.current.values()]; return { far: Math.hypot(bx - ax, by - ay) || 1, turn: Math.atan2(by - ay, bx - ax), mid: [(ax + bx) / 2, (ay + by) / 2] } }
  function drag(e) {
    const was = fingers.current.get(e.pointerId)
    if (!was || !world.current) return
    const two = fingers.current.size === 2
    const before = two ? pair() : null
    fingers.current.set(e.pointerId, [e.clientX, e.clientY])
    const [dx, dy] = [e.clientX - was[0], e.clientY - was[1]]
    moved.current += Math.abs(dx) + Math.abs(dy)
    if (two) {
      const now = pair()
      const twist = Math.atan2(Math.sin(now.turn - before.turn), Math.cos(now.turn - before.turn))
      cam(c => { c.closer(now.far / before.far, ...at(...now.mid)); c.slide(at(...before.mid), at(...now.mid)); c.turnBy(c.inside ? -twist : twist) })
    } else if (fingers.current.size === 1 && moved.current > DRAG) {
      if (grabs.current) cam(c => c.slide(at(...was), at(e.clientX, e.clientY)))
      else {
        // On a touch page one finger up or down is the page's own scroll.
        const tilts = e.pointerType === 'mouse' || full || world.current.cam.inside
        cam(c => c.turnBy(-dx * PER_PIXEL, tilts ? dy * PER_PIXEL * 0.8 : 0))
      }
    }
  }
  function up(e) {
    const alone = fingers.current.delete(e.pointerId) && !fingers.current.size
    if (!alone || moved.current > DRAG || e.type !== 'pointerup' || grabs.current) return
    const before = last.current
    last.current = { t: e.timeStamp, x: e.clientX, y: e.clientY }
    if (e.timeStamp - before.t < TWICE_MS && Math.hypot(e.clientX - before.x, e.clientY - before.y) < 24) { last.current = { t: 0 }; cam(c => c.goTo(...at(e.clientX, e.clientY))); return }
    onTap(e)
  }

  // The wheel scrolls the page until the picture is clicked, and again once the mouse has left it. A pinch on a trackpad is always the picture's.
  useEffect(() => {
    const el = host.current
    const wheel = e => {
      if (!e.ctrlKey && !mine.current && !full) return
      e.preventDefault()
      const by = e.deltaY * (e.deltaMode === 1 ? 18 : 1)
      cam(c => c.closer(Math.exp(-Math.max(-160, Math.min(160, by)) * (e.ctrlKey ? 0.01 : 0.0022)), ...at(e.clientX, e.clientY)))
    }
    const leave = () => { mine.current = false }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerleave', leave)
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('pointerleave', leave) }
  }, [host, cam, at, full])

  const going = e => {
    const sum = { on: 0, side: 0, up: 0, fast: e.shiftKey }
    for (const k of held.current) { const [way, by] = GOES[k]; sum[way] = Math.max(-1, Math.min(1, sum[way] + by)) }
    cam(c => c.go(sum))
  }
  function key(e) {
    if (e.target !== host.current || e.ctrlKey || e.metaKey || e.altKey) return
    const k = e.key.toLowerCase()
    const c = world.current?.cam
    if (!c) return
    if (k === 'home' || k === '0') { e.preventDefault(); reset(); return }
    if (k === 'f' && !e.repeat) { e.preventDefault(); walk(!c.inside); return }
    if (k === 'escape' && c.inside) { e.preventDefault(); e.stopPropagation(); walk(false); return }
    if (k === 'escape' && full) { onFull(); return }
    if (k === '+' || k === '=') { e.preventDefault(); cam(x => x.closer(1.2)); return }
    if (k === '-') { e.preventDefault(); cam(x => x.closer(1 / 1.2)); return }
    if (!GOES[k]) return
    e.preventDefault()
    const [way, by] = GOES[k]
    if (c.inside) {
      if (k === 'arrowleft' || k === 'arrowright') cam(x => x.turnBy(by * 0.12))
      else { held.current.add(k); going(e) }
      return
    }
    // From above the arrows turn and tilt, the letters slide, but for Q and E: straight up and down.
    if (k.startsWith('arrow')) cam(x => x.turnBy(way === 'side' ? by * -0.12 : 0, way === 'on' ? by * 0.08 : 0))
    else if (way === 'up') { held.current.add(k); going(e) }
    else cam(x => x.slide([0, 0], way === 'side' ? [-by * 0.12, 0] : [0, -by * 0.12]))
  }
  const keyUp = e => { if (held.current.delete(e.key.toLowerCase())) going(e) }
  const letGo = () => { held.current.clear(); world.current?.cam.go({ on: 0, side: 0, up: 0 }) }
  // On another floor, or drawn afresh, the view starts from above.
  const fresh = useCallback(() => setInside(false), [])

  return {
    inside, walk, reset, cam, fresh, walls, allWalls,
    /** A picture made just now is as the last one was set. */
    dress: w => w.showWalls(showsWalls.current),
    /** How many fingers are on the picture. */
    fingers: () => fingers.current.size,
    picture: { onPointerDown: down, onPointerMove: drag, onPointerUp: up, onPointerCancel: up, onContextMenu: e => e.preventDefault() },
    keys: { tabIndex: 0, onKeyDown: key, onKeyUp: keyUp, onBlur: letGo },
  }
}

/** Straight up (`by` 1) or down (-1): a bit at a tap, and on for as long as it is held. */
function Lift({ cam, by }) {
  const timer = useRef(null)
  const held = useRef(false)
  const stop = () => { clearTimeout(timer.current); if (held.current) cam(c => c.go({ up: 0 })) }
  useEffect(() => stop, []) // eslint-disable-line react-hooks/exhaustive-deps
  const Icon = by > 0 ? ArrowUp : ArrowDown
  const label = by > 0 ? 'Up' : 'Down'
  return (
    <Btn kind="quiet" className="select-none" aria-label={'Camera ' + label.toLowerCase()} title={'Camera straight ' + label.toLowerCase() + ': hold to keep going'}
      onPointerDown={e => { if (e.button) return; clearTimeout(timer.current); held.current = false; timer.current = setTimeout(() => { held.current = true; cam(c => c.go({ up: by, fast: false })) }, HOLD_MS) }}
      onPointerUp={stop} onPointerLeave={stop} onPointerCancel={() => { stop(); held.current = false }} onContextMenu={e => e.preventDefault()}
      onClick={() => { if (held.current) held.current = false; else cam(c => c.lift(by)) }}>
      <Icon className="w-5 h-5" /> {label}
    </Btn>
  )
}

/** The buttons on the picture. onFull: full screen on and off; children: the page's own, after them. */
export function ViewButtons({ view: { inside, walk, reset, cam, walls, allWalls }, full, onFull, children }) {
  return (
    <div className="absolute left-3 bottom-3 z-[5] flex flex-wrap gap-1 rounded-xl border bg-background shadow-lg p-1" style={{ maxWidth: inside ? 'calc(100% - 10.5rem)' : 'calc(100% - 1.5rem)' }} role="group" aria-label="Move the view" data-corner data-testid="scene-view">
      <IconBtn icon={RotateCw} label="Turn left" onClick={() => cam(c => c.turnBy(c.inside ? -EIGHTH / 2 : -EIGHTH))} />
      <IconBtn icon={RotateCcw} label="Turn right" onClick={() => cam(c => c.turnBy(c.inside ? EIGHTH / 2 : EIGHTH))} />
      <IconBtn icon={Plus} label={inside ? 'Forward' : 'Closer'} onClick={() => cam(c => c.closer(ZOOM))} />
      <IconBtn icon={Minus} label={inside ? 'Back' : 'Further away'} onClick={() => cam(c => c.closer(1 / ZOOM))} />
      <IconBtn icon={ChevronsUp} label={inside ? 'Look up' : 'Look more from above'} onClick={() => cam(c => c.turnBy(0, TENTH))} />
      <IconBtn icon={ChevronsDown} label={inside ? 'Look down' : 'Look more from the side'} onClick={() => cam(c => c.turnBy(0, -TENTH))} />
      <Lift cam={cam} by={1} />
      <Lift cam={cam} by={-1} />
      <IconBtn icon={Footprints} label={inside ? 'See it from above' : 'Walk inside'} aria-pressed={inside} onClick={() => walk(!inside)} data-testid="scene-walk" />
      {!inside && <Btn kind="quiet" aria-pressed={walls} title={walls ? 'Leave out the walls in the way' : 'Show every wall, also those in the way'} onClick={() => allWalls(!walls)} className={walls ? 'bg-muted ring-2 ring-inset ring-foreground' : undefined} data-testid="scene-walls"><BrickWall className="w-5 h-5" /> All walls</Btn>}
      <IconBtn icon={Home} label="Put the view back" onClick={reset} data-testid="scene-reset" />
      {onFull && <IconBtn icon={full ? Minimize : Maximize} label={full ? 'Leave full screen' : 'Full screen'} onClick={onFull} data-testid="scene-full" />}
      {children}
    </div>
  )
}

/** The levels as in a lift, the highest at the top, and all of them at once (not `single`). Inside, a tap takes you to that level. */
export function LevelButtons({ levels, value, inside, single = false, onPick }) {
  const options = [...levels].reverse().map(l => ({ value: l.id, label: l.name }))
  return (
    <div className="absolute left-3 top-3 z-[5] max-w-[45%] rounded-xl border shadow-lg bg-background" data-corner data-testid="scene-levels">
      <Segmented label={inside ? 'Go to a level' : 'Which level'} value={value} onChange={onPick} className="flex-col items-stretch flex-nowrap max-h-[60vh] overflow-y-auto"
        options={inside || single ? options : [{ value: 'all', label: 'All levels' }, ...options]} />
    </div>
  )
}

/** Walks while it is held: pushed forward, back and to the sides. */
export function Stick({ cam }) {
  const [at, setAt] = useState([0, 0])
  const start = useRef(null)
  const R = 44
  const end = () => { start.current = null; setAt([0, 0]); cam(c => c.go({ on: 0, side: 0, fast: false })) }
  useEffect(() => () => cam(c => c.go({ on: 0, side: 0, fast: false })), [cam])
  return (
    <div className="absolute right-4 bottom-4 z-[5] h-32 w-32 rounded-full border-2 border-white/40 bg-black/35 touch-none select-none" data-testid="scene-stick" aria-hidden
      onPointerDown={e => { e.currentTarget.setPointerCapture?.(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); start.current = [r.left + r.width / 2, r.top + r.height / 2] }}
      onPointerMove={e => {
        if (!start.current) return
        let [x, y] = [e.clientX - start.current[0], e.clientY - start.current[1]]
        const far = Math.hypot(x, y)
        if (far > R) { x *= R / far; y *= R / far }
        setAt([x, y])
        cam(c => c.go({ side: x / R, on: -y / R, fast: false }))
      }}
      onPointerUp={end} onPointerCancel={end}>
      <div className="absolute left-1/2 top-1/2 h-14 w-14 rounded-full bg-white/85 shadow-lg" style={{ transform: `translate(calc(-50% + ${at[0]}px), calc(-50% + ${at[1]}px))` }} />
    </div>
  )
}
