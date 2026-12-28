// All the levels of a floor plan in one picture (docs/RESTAURANT_SCENE.md 12):
// each a room of its own (room.js), put at its height. Three ways to see them:
//
//   one        that level alone, where it is, with the way down seen through its floor
//   'all'      lifted apart, so that each can be seen from above
//   inside     all of them where they are, for who walks about in them
//
// It also moves the cabins of the lifts and tells the doors and the escalators
// how they are (rides.js's `states`).

import * as THREE from 'three'
import { onLevel } from '@shared/scene/floor.js'
import { frameOf } from '@shared/scene/frame.js'
import { groundOf } from '@shared/scene/levels.js'
import { makeGround } from '@shared/scene/ground.js'
import { gatesOf, isWay, riseOf } from '@shared/scene/ways.js'
import { cabin } from './climbing.js'
import { toolsFor } from './kinds.js'
import { bake, buildRoom } from './room.js'

const APART = 0.66 // how far apart lifted levels are, for each metre across the floor
const [EASE, NEARLY] = [6, 0.002]

/** Two views of a level that would be drawn the same: things are never changed in place (edit.js). */
function alike(a, b) {
  const list = (x, y) => x.length === y.length && x.every((v, i) => v === y[i] || (isWay(v) && JSON.stringify(v) === JSON.stringify(y[i])))
  return a.high === b.high && a.accent === b.accent && a.view.join() === b.view.join() && list(a.rooms, b.rooms) && list(a.walls, b.walls) && list(a.items, b.items)
}

export function makeHouse(first, mats) {
  const group = new THREE.Group()
  const floors = new Map() // level id: { id, up, high, room, group, y }
  const cabins = new Map() // lift id: { group, ups }
  let plan = first
  let ground = null
  let [show, walking] = [groundOf(first), false]
  let spread = 0
  let states = {}

  const order = () => plan.levels.map(l => floors.get(l.id))
  const seen = f => walking || show === 'all' || f.id === show
  /** How far a level is from where it is, with them lifted apart by `by` (0 to 1). */
  function heights(by) {
    const [x1, y1, x2, y2] = plan.view.map(v => v / 1000)
    const least = (x2 - x1 + y2 - y1) / Math.SQRT2 * APART
    const out = new Map()
    let more = 0
    order().forEach((f, i, all) => { if (i) more += Math.max(0, least - (f.up - all[i - 1].up)) * by; out.set(f.id, f.up + more) })
    return out
  }
  function place() {
    const at = heights(walking || show !== 'all' ? 0 : spread)
    for (const f of floors.values()) {
      f.y = at.get(f.id)
      f.group.position.y = f.y
      f.room.found.position.y = f.y
      f.group.updateMatrixWorld(true)
      f.room.found.updateMatrixWorld(true)
      for (const s of f.room.slots) s.o[2] = s.low + f.y
    }
    cars()
  }
  function dress() {
    const top = order().findLast(seen)
    for (const f of floors.values()) {
      f.group.visible = seen(f)
      for (const p of f.room.peeks) p.visible = !walking && show !== 'all'
      for (const w of f.room.walls) w.tall(walking)
      // A floor over another would keep the sun off it.
      f.group.traverse(m => { if (m.isMesh) { m.userData.takes ??= m.receiveShadow; m.receiveShadow = m.userData.takes && (f === top || !walking && show !== 'all') } })
    }
  }
  function build() {
    const was = new Map(floors)
    floors.clear()
    for (const l of plan.levels) {
      const view = onLevel(plan, l.id)
      const old = was.get(l.id)
      let f = old && alike(old.view, view) ? old : null
      if (f) was.delete(l.id)
      else {
        const room = buildRoom(view, mats)
        for (const s of room.slots) s.low = s.o[2]
        f = { id: l.id, room, group: new THREE.Group() }
        f.group.add(room.group)
        group.add(f.group)
      }
      Object.assign(f, { view, up: l.up / 1000, high: l.high / 1000 })
      floors.set(l.id, f)
    }
    for (const f of was.values()) { group.remove(f.group); f.room.dispose() }
    for (const c of cabins.values()) { group.remove(c.group); c.group.traverse(m => m.geometry?.dispose()) }
    cabins.clear()
    for (const item of plan.items.filter(i => i.kind === 'lift')) {
      const made = new THREE.Group()
      const f = frameOf(item)
      cabin(toolsFor(made, mats, { ...item, rise: riseOf(plan, item) }, f, [0, 2.2], plan.accent))
      const holder = new THREE.Group()
      holder.position.set(f.mid[0], 0, f.mid[1])
      holder.rotation.y = Math.atan2(f.n[0], f.n[1])
      holder.add(bake(made))
      group.add(holder)
      cabins.set(item.id, { group: holder, item })
    }
    ground = makeGround(plan)
    if (show !== 'all' && !floors.has(show)) show = groundOf(plan)
    dress()
    place()
    for (const f of floors.values()) for (const m of f.room.moves) m(states)
  }
  /** The level a height is on, of those a lift serves: the nearest. */
  const nearest = (item, high) => item.joins.map(id => floors.get(id)).reduce((a, b) => (Math.abs(b.up - high) < Math.abs(a.up - high) ? b : a))
  function cars() {
    for (const [id, { group: car, item }] of cabins) {
      const high = floors.get(item.joins[0]).up + (states[id]?.z || 0)
      const f = nearest(item, high)
      car.position.y = f.y + high - f.up
      const one = floors.get(show)
      car.visible = walking || show === 'all' || (high > one.up - 2.3 && high < one.up + one.high && item.joins.includes(show))
    }
  }

  build()
  const house = {
    group,
    get floors() { return order() },
    get shown() { return order().filter(seen) },
    get slots() { return order().flatMap(f => f.room.slots) },
    get walls() { return order().filter(seen).flatMap(f => f.room.walls) },
    get show() { return show },
    ground: (x, y, feet) => ground(x, y, feet),
    setPlan(next) { plan = next; build() },
    /** Which level is seen: an id or 'all'; `inside` while someone walks about in it. True when that is another. */
    look(level, inside) {
      const want = level === 'all' || floors.has(level) ? level : groundOf(plan)
      if (want === show && inside === walking) return false
      // Apart at once when they were together: they glide from where they are.
      if (want !== 'all' || inside) spread = 0
      ;[show, walking] = [want, inside]
      dress()
      place()
      // Its doors and steps may have moved while nobody saw them.
      for (const f of order().filter(seen)) for (const m of f.room.moves) m(states)
      return true
    },
    /** Lifts the levels apart a little more: true while they are on their way. */
    move(dt) {
      if (walking || show !== 'all' || spread === 1) return false
      spread += (1 - spread) * (1 - Math.exp(-EASE * dt))
      if (1 - spread < NEARLY) spread = 1
      place()
      return true
    },
    /** What the camera sees round: { corners, box, base (the floor it looks at), low, top }. */
    get frame() {
      const at = heights(show === 'all' && !walking ? 1 : 0)
      const list = order().filter(f => (walking || show === 'all' ? true : f.id === show))
      const corners = list.flatMap(f => f.room.corners.map(([x, y, z]) => [x, y, z + at.get(f.id)]))
      const ups = list.map(f => at.get(f.id))
      const all = order()
      return { corners, box: list[0].room.box, base: (Math.min(...ups) + Math.max(...ups)) / 2, low: all[0].up, top: all.at(-1).up, ground: house.ground }
    },
    /** Where to stand on a level to walk about on it: { at: [x, y], up }. */
    door(id) {
      const f = floors.get(id)
      const { spots } = plan
      if (spots?.door?.[2] === id) return { at: spots.door.slice(0, 2).map(v => v / 1000), up: f.up }
      const way = plan.items.find(i => isWay(i) && i.joins.includes(id))
      if (way) { const g = gatesOf(plan, way).find(x => x.level === id); return { at: g.at.map((v, i) => v / 1000 + g.out[i] * 0.4), up: f.up } }
      const room = f.view.rooms[0]
      return { at: room ? [0, 1].map(k => room.outline.reduce((n, p) => n + p[k], 0) / room.outline.length / 1000) : [0, 1].map(k => (f.room.box[k] + f.room.box[k + 2]) / 2), up: f.up }
    },
    /** The level of someone whose feet are at a height, in metres. */
    levelAt: feet => order().findLast(f => f.up <= feet + 0.6)?.id || order()[0].id,
    /** How high a person's feet are in the picture; null when they can't be seen. */
    feetOf(p) {
      const f = floors.get(p.level) || floors.get(groundOf(plan))
      if (walking || show === 'all' || f.id === show) return f.y + (p.up || 0)
      const one = floors.get(show)
      const high = f.up + (p.up || 0)
      return p.ride && [p.ride.lane.from, p.ride.lane.to].includes(show) && high > one.up - 1.9 && high < one.up + one.high ? high : null
    },
    /** How the lifts and escalators are: true when something of them moved. */
    ways(next) {
      let moved = false
      for (const [id, s] of Object.entries(next)) { const key = JSON.stringify(s); if (states[id]?.key !== key) { states = { ...states, [id]: { ...s, doors: { ...s.doors }, key } }; moved = true } }
      if (!moved) return false
      cars()
      for (const f of floors.values()) if (f.group.visible) for (const m of f.room.moves) m(states)
      return true
    },
    dispose() { for (const f of floors.values()) f.room.dispose(); for (const c of cabins.values()) c.group.traverse(m => m.geometry?.dispose()) },
  }
  return house
}
