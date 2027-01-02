// All the levels of a floor plan in one picture (docs/RESTAURANT_SCENE.md 12):
// each a room of its own (room.js), put at its height. Three ways to see them:
//
//   one        that level alone, where it is, with the way down seen through its floor
//   'all'      lifted apart, so that each can be seen from above
//   inside     all of them where they are, for who walks about in them
//
// What is picked may be drawn apart from its room (`loose`): the store designer moves,
// turns and resizes it while nothing else is built again. Several are moved as one.
//
// It also moves the cabins of the lifts and tells the doors and the escalators
// how they are (rides.js's `states`).

import * as THREE from 'three'
import { CUTS, holesOf, onLevel } from '@shared/scene/floor.js'
import { frameOf } from '@shared/scene/frame.js'
import { groundOf } from '@shared/scene/levels.js'
import { makeGround } from '@shared/scene/ground.js'
import { isPlatform, raisedAt, shapesFloor, withRaised } from '@shared/scene/raised.js'
import { makeSolid } from '@shared/scene/solid.js'
import { gatesOf, isWay, riseOf, spans } from '@shared/scene/ways.js'
import { cabin } from './climbing.js'
import { toolsFor } from './kinds.js'
import { bake, buildRoom, standing } from './room.js'

const APART = 0.66 // how far apart lifted levels are, for each metre across the floor
const [EASE, NEARLY] = [6, 0.002]

/** What a thing changes of the room round it: its opening in a wall or a floor. */
const shapesRoom = item => CUTS.has(item.kind) || spans(item) || shapesFloor(item)

/** What of a level cooks work at: its baskets and pans are drawn to be taken in hand. */
const workedIn = view => { const all = new Set((view.spots?.cooks || []).flat()); return view.items.filter(i => all.has(i.id)).map(i => i.id).join() }

/** Two views of a level that would be drawn the same: things are never changed in place (edit.js). `loose` (ids) are drawn apart. */
function alike(a, b, loose) {
  const list = (x, y) => x.length === y.length && x.every((v, i) => v === y[i] || (spans(v) && JSON.stringify(v) === JSON.stringify(y[i])))
  return a.high === b.high && a.accent === b.accent && a.view.join() === b.view.join() && workedIn(a) === workedIn(b) && JSON.stringify(a.above) === JSON.stringify(b.above) && list(a.rooms, b.rooms) && list(a.walls, b.walls) && list(...[a, b].map(v => v.items.filter(i => !loose?.has(i.id) || shapesRoom(i))))
}

export function makeHouse(first, mats) {
  const group = new THREE.Group()
  const floors = new Map() // level id: { id, up, high, room, group, y }
  const cabins = new Map() // lift id: { group, ups }
  let plan = first
  let [ground, solid] = [null, null]
  let [show, walking] = [groundOf(first), false]
  let spread = 0
  let states = {}
  let loose = null // { ids, item (the first of them), room, was (what that was built from), key }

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
    lay()
    cars()
  }
  /** What a thing drawn apart is built from: where it stands, which way it looks and how it leans are only laid. */
  const keyOf = item => {
    const f = frameOf(item)
    const cm = v => Math.round(v * 1000)
    return JSON.stringify([item.kind, item.level, item.solid, item.options, plan.accent, item.z && item.z[1] - item.z[0], item.options?.band && item.z, f.size.map(cm), item.outline && [item.faces, f.outline.map(p => p.map((v, i) => cm(v - f.mid[i])))]])
  }
  /** Puts it where its thing is now. */
  function lay() {
    if (!loose) return
    const low = i => (i.z?.[0] ?? 0) / 1000
    const up = by => new THREE.Matrix4().makeTranslation(0, by, 0)
    const m = up(floors.get(loose.item.level)?.y ?? 0).multiply(standing(loose.item)).multiply(up(low(loose.item) - low(loose.was))).multiply(standing(loose.was).invert())
    for (const g of [loose.room.group, loose.room.found]) { g.matrixAutoUpdate = false; g.matrix.copy(m); g.updateMatrixWorld(true) }
    loose.room.group.visible = seen({ id: loose.item.level })
  }
  function drop() { if (!loose) return; group.remove(loose.room.group); loose.room.dispose(); loose = null }
  /** Several are laid as one while they stand to each other as they did. */
  const keyOfAll = items => {
    if (items.length === 1) return keyOf(items[0])
    const from = i => [...frameOf(i).mid, ((i.z?.[0] ?? 0) + (i.raised || 0)) / 1000]
    const [x, y, z] = from(items[0])
    return items.map(i => { const [a, b, c] = from(i); return keyOf(i) + [a - x, b - y, c - z].map(v => Math.round(v * 1000)) + [i.faces, i.lean, i.tip] }).join()
  }
  const idsOf = items => items.map(i => i.id).join()
  /** What is drawn apart as it is now: built again only when more than its place changed. */
  function hold(plain) {
    const here = onLevel(plan, plain[0].level)
    // As high as the floor they are over now.
    const items = withRaised(plain, here.items.map(i => plain.find(p => p.id === i.id) || i))
    const [item] = items
    const [ids, key] = [idsOf(items), keyOfAll(items)]
    if (loose?.ids === ids && loose.key === key) { loose.item = item; return lay() }
    drop()
    const view = { ...here, rooms: [], walls: [], items }
    mats.asked()
    loose = { ids, item, was: item, key, room: buildRoom(view, mats) }
    loose.wants = mats.asked()
    group.add(loose.room.group)
    lay()
  }
  let allWalls = false // none cut low, also seen from above
  function dress() {
    const top = order().findLast(seen)
    for (const f of floors.values()) {
      f.group.visible = seen(f)
      for (const p of f.room.peeks) p.visible = !walking && show !== 'all'
      f.room.ceiling.visible = walking
      for (const r of f.room.roofs) r.visible = walking
      for (const w of f.room.walls) w.tall(walking || allWalls)
      // A floor over another would keep the sun off it.
      f.group.traverse(m => { if (m.isMesh) { m.userData.takes ??= m.receiveShadow; m.receiveShadow = m.userData.takes && (f === top || !walking && show !== 'all') } })
    }
  }
  function build(apart = []) {
    const ids = new Set(apart)
    const free = plan.items.filter(i => ids.has(i.id) && !spans(i) && !shapesFloor(i))
    // Those of one level: a group's others stay in their rooms.
    const held = free.filter(i => i.level === free[0].level)
    const was = new Map(floors)
    floors.clear()
    for (const l of plan.levels) {
      const over = plan.levels[plan.levels.indexOf(l) + 1]
      const view = { ...onLevel(plan, l.id), above: over ? holesOf(onLevel(plan, over.id)) : [] } // what its ceilings leave open
      const old = was.get(l.id)
      const out = held[0]?.level === l.id ? new Set(held.map(i => i.id)) : null
      const skip = out && idsOf(held)
      let f = old && old.skip === skip && !old.short && alike(old.view, view, out) ? old : null
      if (f) was.delete(l.id)
      else {
        mats.asked()
        const room = buildRoom(view, mats, out)
        for (const s of room.slots) s.low = s.o[2]
        f = { id: l.id, room, group: new THREE.Group(), short: false, wants: mats.asked() }
        f.group.add(room.group)
        group.add(f.group)
      }
      Object.assign(f, { view, skip, up: l.up / 1000, high: l.high / 1000, raised: view.items.filter(isPlatform) })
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
    solid = makeSolid(plan, ground)
    if (show !== 'all' && !floors.has(show)) show = groundOf(plan)
    if (held.length) hold(held)
    else drop()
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
    /** Another plan; `apart` are the ids of what to draw on its own (not stairs, a lift or an opening, which shape the rooms). */
    setPlan(next, apart) { plan = next; build(apart) },
    /** Every wall as high as it is, or those between rooms cut low while they are seen from above. */
    set allWalls(on) { allWalls = on; dress() },
    /** Things from files that are here now: the levels that have one are built again, the rest is left. */
    came(names) {
      const needs = wants => names.some(n => wants.has(n))
      for (const f of floors.values()) f.short = needs(f.wants)
      const held = loose?.ids.split(',')
      if (loose && needs(loose.wants)) drop()
      build(held)
    },
    /** What is drawn apart: { ids, item, room }, or null. */
    get loose() { return loose },
    /** All of it as it would be, while a finger moves it: the plan isn't changed. `off` holds it that far before what it hangs on, in metres. */
    try(items, off = 0) {
      const held = items.filter(i => i.level === loose?.item.level && !spans(i) && !shapesFloor(i))
      if (!held.length || loose.ids !== idsOf(held)) return false
      hold(held)
      if (off) { const { n } = frameOf(held[0]); for (const g of [loose.room.group, loose.room.found]) { g.matrix.premultiply(new THREE.Matrix4().makeTranslation(n[0] * off, 0, n[1] * off)); g.updateMatrixWorld(true) } }
      return true
    },
    /** How high a level is in the picture now, in metres. */
    yOf: id => floors.get(id)?.y ?? 0,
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
      return { corners, box: list[0].room.box, base: (Math.min(...ups) + Math.max(...ups)) / 2, low: all[0].up, top: all.at(-1).up, ground: house.ground, solid }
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
      const raised = p.ride ? 0 : raisedAt(f.raised, p.pos, true)
      if (walking || show === 'all' || f.id === show) return f.y + (p.up || 0) + raised
      const one = floors.get(show)
      const high = f.up + (p.up || 0)
      return p.ride && [p.ride.lane.from, p.ride.lane.to].includes(show) && high > one.up - 1.9 && high < one.up + one.high ? high : null
    },
    /** How high the floor is at a place, [x, y, level], or null while that level isn't seen. */
    floorAt([x, y, level = groundOf(plan)]) {
      const f = floors.get(level)
      return f && (walking || show === 'all' || f.id === show) ? f.y + raisedAt(f.raised, [x, y]) : null
    },
    /** What of a thing is taken in hand (station.js), and the screen of a place, as it is drawn now. */
    inHand: (id, level = groundOf(plan)) => floors.get(level)?.room.inHand.get(id) || null,
    screen: key => order().flatMap(f => f.room.slots.filter(s => s.key === key).map(s => ({ ...s, y: f.y })))[0] || null,
    /** How the lifts and escalators are: true when something of them moved. */
    ways(next) {
      let moved = false
      for (const [id, s] of Object.entries(next)) { const key = JSON.stringify(s); if (states[id]?.key !== key) { states = { ...states, [id]: { ...s, doors: { ...s.doors }, key } }; moved = true } }
      if (!moved) return false
      cars()
      for (const f of floors.values()) if (f.group.visible) for (const m of f.room.moves) m(states)
      return true
    },
    dispose() { drop(); for (const f of floors.values()) f.room.dispose(); for (const c of cabins.values()) c.group.traverse(m => m.geometry?.dispose()) },
  }
  return house
}
