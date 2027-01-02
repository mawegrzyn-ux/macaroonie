// The room in 3D in the store designer (pages/StoreDesigner.jsx): the same picture
// as the live restaurant's (three/world.js), with no real screens in it, and built
// in by hand (docs/RESTAURANT_SCENE.md 13). `large` fills the page's middle, seen
// and moved about as the live page's is (View.jsx), with its staff standing still;
// else it is the small one beside the plan.
//
// What is picked (`picked`: ids) is drawn apart from the room (house.js), so moving,
// turning and resizing it is quick: the room is built again only when something else is
// picked. A drag is shown here and told once, at its end, so it is one step for
// Undo. Where a thing goes is moveTo()'s (shared/scene/edit.js), as on the plan.

import { useContext, useEffect, useRef, useState } from 'react'
import { BoxSelect, Minus, Plus, RotateCcw, RotateCw, Users } from 'lucide-react'
import { Btn, Check, IconBtn, Note, pickedCls } from '@/components/kit'
import { boxOf, degrees, find, leanTo, leans, moveTo, turnTo } from '@shared/scene/edit.js'
import { isGroup, moveAll, turnAll, withGroup } from '@shared/scene/several.js'
import { CUTS } from '@shared/scene/floor.js'
import { footprintOf, frameOf, leanOf, reachesOf } from '@shared/scene/frame.js'
import { pulledTo, reachOf, stepSeen, turnedTo } from '@shared/scene/hand.js'
import { makeCast } from '@shared/scene/people.js'
import { placesOf } from '@shared/scene/places.js'
import { raiseOf, shapesFloor } from '@shared/scene/raised.js'
import { standsOn } from '@shared/scene/things.js'
import { makeWalk } from '@shared/scene/walk.js'
import { spans } from '@shared/scene/ways.js'
import { inside } from '@shared/scene/shape.js'
import { Brand } from './finishes'
import { LevelButtons, Stick, ViewButtons, useView } from '../View'
import { makeWorld } from '../three/world.js'

const FOLLOW_MS = 350 // the room is built again this long after the last change to it
const PICK_MS = 60    // and once a thing is picked, when its mark is on the page
const DRAG = 7        // a finger that moved less than this tapped
const STICK = 12      // how near a line a thing sticks to it, in pixels
const HANDLE = 24     // half of what a finger needs on the round handle
const CLEAR = 58      // pixels from a thing's middle to its handle at the least, so that a small thing can be taken without it
const EIGHTH = Math.PI / 4
const OUT = 0.14      // metres a door is held before its wall while it is dragged, or the wall would hide it
const [BLUE, RED, GREEN, ORANGE] = ['#4da3ff', '#ff6b5e', '#35b57c', '#f09a3e']
const NOBODY = []
// What is drawn on each round handle: a turn on the floor, over to the front and back, and over to the sides.
const GLYPHS = {
  turn: 'M-5.5 2.5A6 6 0 1 1 3 5.2M-1 7l4.2-1.7L1.6 1',
  lean: 'M0 7V-7M-3.5-3.5L0-7l3.5 3.5M-3.5 3.5L0 7l3.5-3.5',
  tip: 'M-7 0H7M-3.5-3.5L-7 0l3.5 3.5M3.5-3.5L7 0l-3.5 3.5',
}

/** From how low to how high it is as it stands or lies, in metres. */
const heights = item => reachesOf(item).map(v => v / 1000)
/** Where the handle of a thing is that leans it, or tips it, at an angle: over it and beside it, `least` metres from its middle or more. `y` is its level's height. */
function pullAt(item, how, y, least) {
  const f = frameOf(item)
  const lies = leanOf(item)
  const [z1, z2] = (item.z || [0, 900]).map(v => v / 1000)
  const mid = [...f.mid, y + (z1 + z2) / 2 + (lies?.rise || 0)]
  const [W, H] = [f.size[0] / 2, (z2 - z1) / 2]
  const tip = lies?.tip || 0
  const far = Math.max(least, (how === 'lean' ? Math.abs(H * Math.cos(tip)) + Math.abs(W * Math.sin(tip)) : W) + 0.3)
  const over = a => [f.n[0] * Math.sin(a), f.n[1] * Math.sin(a), Math.cos(a)] // up, leant by it
  const up = over(lies?.lean || 0)
  return { mid, at: deg => { const a = deg * Math.PI / 180; const way = how === 'lean' ? over(a) : [0, 1, 2].map(i => (f.right[i] || 0) * Math.cos(a) - up[i] * Math.sin(a)); return mid.map((v, i) => v + way[i] * far) } }
}

/** How far a raised floor lifts a thing where it is now, in metres. */
const liftIn = (plan, item) => raiseOf(plan.items.filter(i => i.level === item.level), item) / 1000

/** Drawn on its own while it is picked: anything but what shapes the rooms round it (house.js). */
const apart = item => !!item && !spans(item) && !shapesFloor(item)

export default function Room3d({ plan, level, picked, several = false, onSeveral, onTap, onPick, onPlan, onLevel, onCopy, onRemove, onGroup, onUngroup, part = null, onPart, middle, wrong, locked, large }) {
  const brand = useContext(Brand)
  const [all, setAll] = useState(false)
  const [folk, setFolk] = useState(true)
  const [failed, setFailed] = useState(false)
  const host = useRef(null)
  const box = useRef(null)
  const over = useRef(null)
  const bar = useRef(null)
  const map = useRef(null)
  const world = useRef(null)
  const wake = useRef(() => {})
  const cast = useRef(NOBODY)
  const act = useRef(null)      // what is in the hand: { ids, how: 'move', 'turn', 'lean' or 'tip', ... now: { plan, lines } }
  const many = plan.levels.length > 1
  const now = useRef({})
  now.current = { plan, picked, part, level, wrong, locked, large, shown: all && many ? 'all' : level }

  const view = useView({ host, world, wake, full: large, onTap: tap })
  const at = e => { const r = host.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }

  /** What was tapped: a thing, else the wall or the floor that is seen there. */
  function tap(e) {
    const w = world.current
    const hit = w?.pick(...at(e))
    const adds = several || e.shiftKey || e.ctrlKey || e.metaKey
    if (hit?.item || adds || !onPart || locked) return onTap(hit?.item ? [hit.item] : [], adds)
    const there = w?.roomAt(...at(e))
    if (there?.wall) return onPart({ kind: 'wall', wall: there.wall })
    const room = there && plan.rooms.find(r => r.level === there.level && inside(r.outline, there.floor.map(v => v * 1000)))
    return room ? onPart({ kind: 'room', room: room.id }) : onTap([], false)
  }

  useEffect(() => {
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none'
    canvas.setAttribute('aria-hidden', 'true')
    let w
    try { w = makeWorld(canvas, now.current.plan, brand) } catch (e) { console.warn('No 3D here', e); setFailed(true); return undefined }
    box.current.appendChild(canvas)
    world.current = w
    view.dress(w)
    drawn.current = null
    let [frame, last] = [0, 0]
    const step = t => {
      frame = 0
      const moving = w.move(last ? Math.min(0.25, (t - last) / 1000) : 0.016)
      last = moving ? t : 0
      w.cast(cast.current, 0, 0)
      w.draw(0)
      mark()
      if (moving) frame = requestAnimationFrame(step)
    }
    wake.current = () => { if (!frame) frame = requestAnimationFrame(step) }
    w.onCrowd = () => wake.current()
    // Up the stairs on foot, the page is on that level too.
    w.onLevel = id => onLevelNow.current?.(id)
    const ro = new ResizeObserver(([e]) => { w.resize(Math.floor(e.contentRect.width), Math.floor(e.contentRect.height)); wake.current() })
    ro.observe(box.current)
    return () => { cancelAnimationFrame(frame); ro.disconnect(); wake.current = () => {}; world.current = null; w.dispose(); canvas.remove() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const onLevelNow = useRef(null)
  onLevelNow.current = onLevel

  const drawn = useRef(null) // { plan, ids }: what the picture shows, and what is drawn apart
  const those = (p, ids) => p.items.filter(i => ids.includes(i.id))
  const loose = (p, ids) => those(p, ids).filter(apart).map(i => i.id)
  /** The picture as the page is now. Quick when only what is picked changed. */
  function draw() {
    const w = world.current
    if (!w) return
    const { plan: next, picked: ids, shown } = now.current
    w.setPlan(next, loose(next, ids))
    w.setLevel(shown)
    // Every screen lit: which device is where is the live page's.
    w.show(new Set(), new Set(placesOf(next).map(p => p.place)))
    drawn.current = { plan: next, ids: loose(next, ids).join() }
    wake.current()
  }
  useEffect(() => {
    if (!world.current) return undefined
    const mine = those(plan, picked)
    const same = drawn.current?.ids === loose(plan, picked).join()
    if (same && drawn.current.plan === plan) { wake.current(); return undefined }
    if (!drawn.current || (same && mine.length && mine.every(i => apart(i) && !CUTS.has(i.kind)))) { draw(); return undefined }
    const t = setTimeout(draw, drawn.current.plan === plan ? PICK_MS : FOLLOW_MS)
    return () => clearTimeout(t)
  }, [plan, picked]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { world.current?.setLevel(all && many ? 'all' : level); wake.current() }, [level, all, many])
  useEffect(() => { wake.current() }, [wrong, part])

  // The staff at their places, standing still: worked out once the hand rests.
  const people = large && folk
  useEffect(() => {
    if (!people) { cast.current = NOBODY; wake.current(); return undefined }
    const t = setTimeout(() => {
      const c = makeCast(plan, makeWalk(plan), { accent: plan.accent })
      for (let i = 0; i < 8; i += 1) c.tick(0.25)
      cast.current = c.people.filter(p => !p.hidden)
      wake.current()
    }, cast.current.length ? FOLLOW_MS * 2 : 0)
    return () => clearTimeout(t)
  }, [plan, people])

  // ── The marks over the picture ───────────────────────────────────
  /** Draws what is picked, its handle and what it sticks to, where they are in the picture now. */
  function mark() {
    const w = world.current
    const svg = over.current
    if (!w || !svg) return
    const { plan: saved, picked: ids, level: here, wrong: bad, locked: off, large: big, shown } = now.current
    const a = act.current
    const current = a?.now?.plan || saved
    const mine = those(current, ids)
    const item = mine.length === 1 ? mine[0] : null
    const out = []
    const seen = i => shown === 'all' || i.level === here || i.joins?.includes(here)
    const line = (pts, colour, wide, fill = 'none') => { const p = pts.map(q => w.project(q)); if (p.every(Boolean)) out.push(`<polygon points="${p.map(q => q.map(v => v.toFixed(1)).join()).join(' ')}" fill="${fill}" fill-opacity=".16" stroke="${colour}" stroke-width="${wide}" stroke-linejoin="round"/>`); return p }
    const foot = i => { const y = w.yOf(i.level) + liftIn(current, i) + (standsOn(i) ? heights(i)[0] : 0.02); return footprintOf(i).map(([px, py]) => [px, py, y]) }
    for (const i of current.items) if (bad?.has(i.id) && !ids.includes(i.id) && seen(i)) line(foot(i), RED, 2)
    // The wall or the room that is picked.
    const face = now.current.part?.kind === 'wall' && current.walls.find(x => x.id === now.current.part.wall)
    if (face && seen(face)) { const y = w.yOf(face.level); const [p, q] = face.line.map(v => v.map(n => n / 1000)); const [lo, hi] = (face.z || [0, 2600]).map(v => v / 1000 + y); line([[...p, lo], [...q, lo], [...q, hi], [...p, hi]], BLUE, 3) }
    const floor = now.current.part?.kind === 'room' && current.rooms.find(x => x.id === now.current.part.room)
    if (floor && seen(floor)) line(floor.outline.map(p => [p[0] / 1000, p[1] / 1000, w.yOf(floor.level) + 0.02]), BLUE, 3)
    let top = null
    const handles = [] // { how, at (in the picture), ... }
    /** A round handle on a line from the thing's middle. */
    const knob = (how, from, to, colour) => {
      handles.push({ how, at: to })
      out.push(`<path d="M${from.join()}L${to.join()}" stroke="${colour}" stroke-width="2.5"/><g data-testid="designer-handle${how === 'turn' ? '' : '-' + how}" transform="translate(${to.join()})"><circle r="14" fill="#fff" stroke="${colour}" stroke-width="3"/><path d="${GLYPHS[how]}" fill="none" stroke="#1b2026" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>`)
    }
    // Several: each marked, the buttons over the middle of them, and the lines they stick to.
    if (mine.length > 1) {
      const [x1, y1, x2, y2] = current.view.map(v => v / 1000)
      const y = w.yOf(mine[0].level) + 0.015
      for (const l of a?.now?.lines || []) { const [q, r] = l.x != null ? [w.project([l.x / 1000, y1, y]), w.project([l.x / 1000, y2, y])] : [w.project([x1, l.y / 1000, y]), w.project([x2, l.y / 1000, y])]; if (q && r) out.push(`<path d="M${q.join()}L${r.join()}" stroke="${BLUE}" stroke-width="1.5"/>`) }
      const on = mine.filter(seen)
      for (const i of on) line(foot(i), bad?.has(i.id) ? RED : BLUE, 3, BLUE)
      const tops = on.map(i => w.project([...frameOf(i).mid, w.yOf(i.level) + liftIn(current, i) + Math.min(heights(i)[1], 2.6) + 0.12])).filter(Boolean)
      if (tops.length) top = [tops.reduce((n, p) => n + p[0], 0) / tops.length, Math.min(...tops.map(p => p[1]))]
    }
    if (item && seen(item)) {
      const y = w.yOf(item.level) + liftIn(current, item)
      const f = frameOf(item)
      if (a?.far > DRAG && a.how === 'move' && standsOn(item) !== 'wall') {
        // Squares of half a metre round it, on the floor.
        const [cx, cy] = f.mid.map(v => Math.round(v * 2) / 2)
        const p = (px, py) => w.project([px, py, y + 0.015])
        for (let k = -3; k <= 3; k += 1) for (const [q, r] of [[p(cx + k / 2, cy - 1.5), p(cx + k / 2, cy + 1.5)], [p(cx - 1.5, cy + k / 2), p(cx + 1.5, cy + k / 2)]]) if (q && r) out.push(`<path d="M${q.map(v => v.toFixed(1)).join()}L${r.map(v => v.toFixed(1)).join()}" stroke="#fff" stroke-opacity=".38"/>`)
        const [x1, y1, x2, y2] = current.view.map(v => v / 1000)
        for (const l of a.now?.lines || []) { const [q, r] = l.x != null ? [p(l.x / 1000, y1), p(l.x / 1000, y2)] : [p(x1, l.y / 1000), p(x2, l.y / 1000)]; if (q && r) out.push(`<path d="M${q.join()}L${r.join()}" stroke="${BLUE}" stroke-width="1.5"/>`) }
      }
      line(foot(item), bad?.has(item.id) ? RED : BLUE, 3.5, BLUE)
      const [low, high] = heights(item)
      top = w.project([...f.mid, y + Math.min(high, 2.6) + 0.12])
      if (!off && turns(item)) {
        const [front, ground] = [leanOf(item)?.spread[3] ?? f.size[1] / 2, y + (standsOn(item) ? low : 0.02)]
        let handle = w.project([0, 1].map(k => f.mid[k] + f.n[k] * (front + 0.4)).concat(ground))
        const from = w.project(f.mid.concat(ground))
        const far = handle && from && Math.hypot(handle[0] - from[0], handle[1] - from[1])
        if (far > 1 && far < CLEAR) handle = [0, 1].map(k => from[k] + (handle[k] - from[k]) / far * CLEAR)
        if (handle && from) knob('turn', from, handle, BLUE)
      }
      // One that leans it and one that tips it, as far out as a finger needs.
      if (!off && leans(item)) for (const [how, colour] of [['lean', GREEN], ['tip', ORANGE]]) {
        const { mid } = pullAt(item, how, y, 0)
        const from = w.project(mid)
        const metre = from && w.pixelsAt(mid)
        const to = from && w.project(pullAt(item, how, y, CLEAR / metre).at(item[how] || 0))
        if (to) knob(how, from, to, colour)
      }
    }
    now.current.handles = handles
    svg.innerHTML = out.join('')
    // The buttons over it, kept inside the picture; away while it is moved.
    if (bar.current) {
      const r = host.current.getBoundingClientRect()
      const [bw, bh] = [bar.current.offsetWidth, bar.current.offsetHeight]
      const show = top && !(a?.far > DRAG)
      // Over the handles too, else under all of it.
      const ys = handles.map(h => h.at[1])
      const above = Math.min(top?.[1] ?? 0, ...ys.map(v => v - 8)) - bh - 14
      const under = Math.max(top?.[1] ?? 0, ...ys) + 28
      const to = above >= 8 || under + bh > r.height - 72 ? above : under
      bar.current.style.visibility = show ? 'visible' : 'hidden'
      if (show) {
        const x = Math.max(8, Math.min(r.width - bw - 8, top[0] - bw / 2))
        let y = Math.max(8, Math.min(r.height - bh - 8, to))
        // Clear of what stands in the corners: over the view's buttons, under the levels and the small map.
        const corners = [...host.current.parentElement.querySelectorAll('[data-corner]')].map(e => e.getBoundingClientRect()).filter(c => c.width)
          .map(c => ({ x1: c.left - r.left, x2: c.right - r.left, y1: c.top - r.top, y2: c.bottom - r.top }))
        for (const high of [false, true]) for (const c of corners) {
          if ((c.y1 + c.y2 < r.height) !== high || x + bw < c.x1 || x > c.x2) continue
          y = high ? Math.max(y, c.y2 + 8) : Math.min(y, c.y1 - bh - 8)
        }
        bar.current.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`
      }
    }
    if (big) {
      const [cw, ch] = [host.current.clientWidth, host.current.clientHeight]
      const spot = w.planeAt(cw / 2, ch / 2, w.yOf(here))
      // What is added goes where the picture looks.
      if (spot && middle) middle.current = spot.map(v => v * 1000)
      if (map.current && spot) { map.current.setAttribute('cx', spot[0] * 1000); map.current.setAttribute('cy', spot[1] * 1000) }
    }
  }

  // ── The hand ─────────────────────────────────────────────────────
  /** What hangs on a wall goes by the wall, and stairs by the page's own numbers. */
  const turns = item => standsOn(item) !== 'wall' && !CUTS.has(item.kind)

  function down(e) {
    const w = world.current
    // A second finger is the view's: what was in the hand goes back.
    if (act.current) { drop(false); return }
    if (!w || locked || view.fingers() || e.button || e.shiftKey) return view.picture.onPointerDown(e)
    const [x, y] = at(e)
    const mine = picked.length === 1 && find(plan, picked[0])
    const off = h => Math.hypot(h.at[0] - x, h.at[1] - y)
    const [handle] = mine ? [...now.current.handles || []].filter(h => off(h) < HANDLE).sort((p, q) => off(p) - off(q)) : []
    if (handle?.how === 'turn') act.current = { ids: picked, how: 'turn', mid: boxOf(mine).mid, z: w.yOf(mine.level) + liftIn(plan, mine) + (standsOn(mine) ? heights(mine)[0] : 0) }
    else if (handle) act.current = { ids: picked, how: handle.how, was: mine[handle.how] || 0 }
    else {
      const hit = w.grab(x, y)
      // A finger moves only what is picked, a mouse any thing. In the small picture a finger turns and picks: the page scrolls under it.
      const taken = hit?.item && picked.includes(hit.item)
      const item = hit?.item && (taken || (e.pointerType === 'mouse' && !several && !e.ctrlKey && !e.metaKey)) && (large || e.pointerType === 'mouse') && find(plan, hit.item)
      if (!item) return view.picture.onPointerDown(e)
      const ids = taken ? picked : withGroup(plan, [item.id])
      const wall = ids.length === 1 && standsOn(item) === 'wall' ? w.wallAt(x, y) : null
      act.current = { ids, hit: item.id, how: 'move', mid: boxOf(item).mid, z: hit.at[2], from: w.planeAt(x, y, hit.at[2]), wall }
    }
    Object.assign(act.current, { x, y, far: 0, pointer: e.pointerId })
    host.current.setPointerCapture?.(e.pointerId)
    host.current.focus({ preventScroll: true })
  }
  function move(e) {
    const a = act.current
    if (!a) return view.picture.onPointerMove(e)
    if (e.pointerId !== a.pointer) return undefined
    const w = world.current
    const [x, y] = at(e)
    a.far = Math.max(a.far, Math.hypot(x - a.x, y - a.y))
    if (a.far <= DRAG) return undefined
    if (picked !== a.ids) onPick(a.ids)
    now.current.picked = a.ids
    const [id] = a.ids
    const item = find(plan, id)
    const free = loose(plan, a.ids)
    if (free.length && (drawn.current?.ids !== free.join() || drawn.current.plan !== plan)) draw()
    if (a.how === 'turn') {
      const to = w.planeAt(x, y, a.z)
      if (to) a.now = { plan: turnTo(plan, id, turnedTo(a.mid, to.map(v => v * 1000), degrees(item))) }
    } else if (a.how !== 'move') {
      const now = a.now ? find(a.now.plan, id) : item
      const high = w.yOf(item.level) + liftIn(plan, now)
      const pull = pullAt(now, a.how, high, CLEAR / w.pixelsAt(pullAt(now, a.how, high, 0).mid))
      a.was = pulledTo(d => w.project(pull.at(d)), [x, y], a.was)
      a.now = { plan: leanTo(plan, id, { [a.how]: a.was }) }
    } else {
      const to = w.planeAt(x, y, a.z)
      const wall = a.wall && w.wallAt(x, y)
      // Along the same wall it keeps under the finger as it was taken; on another it goes there.
      const same = wall && Math.abs(wall.n[0] - a.wall.n[0]) + Math.abs(wall.n[1] - a.wall.n[1]) < 0.01
      const mid = wall ? [0, 1].map(i => (same ? a.mid[i] + (wall.at[i] - a.wall.at[i]) * 1000 : wall.at[i] * 1000)) : to && a.from && [0, 1].map(i => a.mid[i] + (to[i] - a.from[i]) * 1000)
      if (mid) {
        const p = [a.mid[0] / 1000, a.mid[1] / 1000]
        const [q, r] = [w.project([...p, a.z]), w.project([p[0] + 0.5, p[1], a.z])]
        const reach = reachOf(STICK, q && r ? Math.hypot(q[0] - r[0], q[1] - r[1]) * 2 : 100)
        a.now = a.ids.length > 1 ? moveAll(plan, a.ids, [mid[0] - a.mid[0], mid[1] - a.mid[1]], reach) : moveTo(plan, id, mid, reach)
      }
    }
    if (a.now) w.try(those(a.now.plan, a.ids), a.ids.length === 1 && CUTS.has(item.kind) ? OUT : 0)
    wake.current()
    return undefined
  }
  /** Lets go of what is in the hand: `keep` leaves it where it is, else it goes back. */
  function drop(keep) {
    const a = act.current
    act.current = null
    if (keep && a.now) onPlan(a.now.plan)
    else if (a.now) world.current?.try(those(plan, a.ids))
    wake.current()
  }
  function up(e) {
    const a = act.current
    if (!a) return view.picture.onPointerUp(e)
    if (e.pointerId !== a.pointer) return undefined
    if (a.far > DRAG) return drop(e.type === 'pointerup')
    act.current = null
    if (e.type === 'pointerup' && a.how === 'move') onTap([a.hit], several || e.shiftKey || e.ctrlKey || e.metaKey)
    return undefined
  }
  function key(e) {
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    const item = !locked && picked.length > 0 && find(plan, picked[0])
    if (e.key === 'Escape' && act.current) { e.stopPropagation(); return drop(false) }
    // With a thing picked the arrows move it, the way they point in the picture; Delete and Escape are the page's.
    if (item && !e.ctrlKey && !e.metaKey && !e.altKey && (arrow || e.key === 'Delete' || (e.key === 'Escape' && !view.inside))) {
      if (!arrow) return undefined
      e.preventDefault()
      e.stopPropagation()
      const [dx, dy] = stepSeen(world.current.cam.view.turn, ...arrow)
      const { mid } = boxOf(item)
      if (picked.length > 1) return onPlan(moveAll(plan, picked, [dx, dy]).plan)
      return onPlan(moveTo(plan, item.id, [mid[0] + dx, mid[1] + dy], 0).plan)
    }
    // The arrows turn the picture: they don't move the wall that is picked as well.
    if (arrow) e.stopPropagation()
    return view.keys.onKeyDown(e)
  }

  const item = picked.length === 1 && find(plan, picked[0])
  const hand = { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onContextMenu: view.picture.onContextMenu }
  const turnBy = by => view.cam(c => c.turnBy(by))
  const closer = by => view.cam(c => c.closer(by))
  return (
    <div className={large ? 'relative flex-1 min-w-0 min-h-[420px] rounded-xl overflow-hidden bg-black' : 'relative shrink-0 rounded-xl overflow-hidden bg-black aspect-[4/3]'} data-testid="designer-3d">
      <div ref={host} role="application" aria-label="The room in 3D" {...view.keys} onKeyDown={key} {...hand}
        className="absolute inset-0 select-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white" style={{ touchAction: large ? 'none' : 'pan-y', cursor: 'grab' }}>
        <div ref={box} className="absolute inset-0" />
        <svg ref={over} className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden data-testid="designer-3d-marks" />
      </div>
      {failed && <Note className="absolute left-3 bottom-3">This browser can&apos;t draw the room in 3D. The plan works without it.</Note>}
      {!failed && large && !locked && item && !spans(item) && (
        <div ref={bar} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 z-[5] flex gap-1 rounded-xl border bg-background shadow-lg p-1" role="group" aria-label={item.name || 'What is picked'} data-testid="designer-3d-bar">
          {turns(item) && <Btn className="border-0" onClick={() => onPlan(turnTo(plan, item.id, degrees(item) + 45))}>Turn</Btn>}
          {(item.lean || item.tip) && <Btn className="border-0" onClick={() => onPlan(leanTo(plan, item.id, { lean: 0, tip: 0 }))}>Stand up</Btn>}
          <Btn className="border-0" onClick={onCopy}>Copy</Btn>
          <Btn className="border-0" onClick={onRemove}>Remove</Btn>
        </div>
      )}
      {!failed && large && !locked && picked.length > 1 && (
        <div ref={bar} style={{ visibility: 'hidden' }} className="absolute left-0 top-0 z-[5] flex gap-1 rounded-xl border bg-background shadow-lg p-1" role="group" aria-label={picked.length + ' things'} data-testid="designer-3d-bar">
          <Btn className="border-0" onClick={() => onPlan(turnAll(plan, picked, 45))}>Turn</Btn>
          {isGroup(plan, picked) ? <Btn className="border-0" onClick={onUngroup}>Ungroup</Btn> : <Btn className="border-0" onClick={onGroup}>Group</Btn>}
          <Btn className="border-0" onClick={onCopy}>Copy</Btn>
          <Btn className="border-0" onClick={onRemove}>Remove</Btn>
        </div>
      )}
      {!failed && large && many && <LevelButtons levels={plan.levels} value={view.inside ? level : now.current.shown} inside={view.inside} onPick={id => { setAll(id === 'all'); if (id !== 'all') onLevel(id) }} />}
      {!failed && !large && many && <div className="absolute left-2 top-2 rounded-lg border bg-background px-3"><Check checked={all} onChange={setAll} label="All levels" testid="designer-3d-all" /></div>}
      {!failed && large && <>
        <ViewButtons view={view}>{!locked && <IconBtn icon={BoxSelect} label={several ? 'Stop picking several' : 'Pick several'} aria-pressed={several} className={several ? pickedCls : undefined} onClick={() => onSeveral(!several)} data-testid="designer-3d-several" />}<IconBtn icon={Users} label={folk ? 'Hide the staff' : 'Show the staff'} aria-pressed={folk} onClick={() => setFolk(!folk)} data-testid="designer-3d-folk" /></ViewButtons>
        {view.inside ? <Stick cam={view.cam} /> : <SmallMap plan={plan} level={level} picked={picked} spot={map} onGo={p => view.cam(() => world.current.lookAt(p))} />}
      </>}
      {!failed && !large && (
        <div className="absolute left-2 bottom-2 flex rounded-lg border bg-background" role="group" aria-label="Move the view">
          <IconBtn icon={RotateCw} label="Turn the room left" onClick={() => turnBy(-EIGHTH)} />
          <IconBtn icon={RotateCcw} label="Turn the room right" onClick={() => turnBy(EIGHTH)} />
          <IconBtn icon={Plus} label="Room closer" onClick={() => closer(1.35)} />
          <IconBtn icon={Minus} label="Room further away" onClick={() => closer(1 / 1.35)} />
        </div>
      )}
    </div>
  )
}

/** The plan, small, in the corner of the picture: a tap goes there. `spot` marks what the picture looks at. */
function SmallMap({ plan, level, picked, spot, onGo }) {
  const [x1, y1, x2, y2] = plan.view
  const px = Math.max(x2 - x1, y2 - y1) / 170
  const pts = list => list.map(p => p.join()).join(' ')
  const go = e => {
    const s = e.currentTarget
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(s.getScreenCTM().inverse())
    onGo([p.x, p.y])
  }
  return (
    <div className="absolute right-3 top-3 z-[5] w-[170px] h-[144px] rounded-xl border bg-background shadow-lg p-2 max-[1100px]:hidden" data-corner data-testid="designer-map">
      <svg viewBox={`${x1 - 4 * px} ${y1 - 4 * px} ${x2 - x1 + 8 * px} ${y2 - y1 + 8 * px}`} className="w-full h-full cursor-pointer touch-manipulation" role="img" aria-label="The plan from above: tap it to look there" onClick={go}>
        {plan.rooms.filter(r => r.level === level).map(r => <polygon key={r.id} points={pts(r.outline)} fill="#f1ece2" stroke="#1b2026" strokeWidth={2 * px} />)}
        {plan.items.filter(i => i.solid !== false && (i.level === level || i.joins?.includes(level))).map(i => <polygon key={i.id} points={pts(footprintOf(i).map(p => p.map(v => v * 1000)))} fill={picked.includes(i.id) ? '#0b6bcb' : '#c3b9a6'} />)}
        <circle ref={spot} r={5 * px} fill="none" stroke="#b3261e" strokeWidth={2.5 * px} />
      </svg>
    </div>
  )
}
