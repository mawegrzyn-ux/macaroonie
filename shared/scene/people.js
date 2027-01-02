// The people in the restaurant scene (docs/RESTAURANT_SCENE.md). Nobody here
// is invented by a timer: a guest is there because an order is, and leaves
// when the kitchen says it is done; the cooks work while there is something
// to cook. makeCast() is told the kitchen's orders and says where everyone is
// going and what they are doing (`doing`, `carry`, and a cook's `task` with the
// tools of a station: chores.js); crowd.js moves them among
// each other, rides.js on stairs, escalators and in lifts, and the page draws them (admin/src/components/scene/three/person.js).

import { EDGE, HANDLE, secsOf, stationOf } from './chores.js'
import { makeCrowd } from './crowd.js'
import { backOf, footprintOf, frameOf, leanOf } from './frame.js'
import { groundOf } from './levels.js'
import { raisedAt, raiseOf } from './raised.js'
import { makeRides } from './rides.js'
import { inside } from './shape.js'

const TOPS = [0xc8483a, 0x3f6fb0, 0xe2ad47, 0x6d5599, 0xe9e4d8, 0x2f8f82, 0xcf7596, 0x46556a, 0x55704a]
const LEGS = [0x2f3a55, 0x3c3d46, 0x6b5a48, 0x232a38, 0x8c8371]
const COATS = [0x3a4252, 0x6b5442, 0x7a3f3a, 0x2f4a46, 0x2a2b30]
const PACKS = [0x2c3346, 0x7c2f2c, 0x3d4a35, 0x26262b, 0x8a6a3c]
const SHOES = [0x1c1a1c, 0xe8e6e2, 0x5a3b28, 0x2f4668]
export const WAITS = ['phone', 'hips', 'look', 'arms']

const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
const one = (list, n) => list[n % list.length]
/** How someone looks and moves: always the same for the same id. Each trait has a number of its own. `figure` picks one of the shapes (people/folk.js) and their hair's colour. */
export function lookOf(id) {
  const n = trait => hash(id + ':' + trait)
  const part = trait => (n(trait) % 1000) / 1000
  const woman = part('woman') < 0.5
  const over = part('over')
  return {
    woman, figure: n('figure') % 1000, top: one(TOPS, n('top')), legs: one(LEGS, n('legs')), shoes: one(SHOES, n('shoes')),
    glasses: part('glasses') < 0.22, beard: !woman && part('beard') < 0.4, coat: over < 0.22 ? one(COATS, n('coat')) : null, pack: over > 0.78 ? one(PACKS, n('pack')) : null,
    tall: 0.96 + part('tall') * 0.08, pace: 1.2 + part('pace') * 0.4, idles: one(WAITS, n('waits')), beat: part('beat') * 10,
  }
}

/** Where someone stands to use a thing, and the way they look then. */
export function standAt(item, side = 1, reach = 0.42) {
  const f = frameOf(item)
  const lies = leanOf(item)?.spread
  const out = (lies ? (side > 0 ? lies[3] : -lies[2]) : f.size[1] / 2) + reach
  return { at: [f.mid[0] + f.n[0] * out * side, f.mid[1] + f.n[1] * out * side, item.level], look: [-f.n[0] * side, -f.n[1] * side] }
}

/** Where a cook stands at a thing: before it, behind a table guests sit at, or in a room for the cold. */
export function cookAt(item) {
  if (item.kind === 'teppanTable') return standAt(item, -1, EDGE)
  if (item.kind !== 'coldRoom') return standAt(item, 1, EDGE)
  const f = frameOf(item)
  return { at: [...f.mid, item.level], look: f.n.map(v => -v) }
}

const isOnline = o => /^(web|gf)-/.test(o.id)
/** Someone stands at the counter for this order: not a table's, not an online one. */
const isCounter = o => o.counter && !isOnline(o)

export function makeCast(plan, walk, { accent = 0x1f7a4c } = {}) {
  const items = plan.items || []
  const mm = ([x, y, level]) => [x / 1000, y / 1000, level]
  const spots = plan.spots || {}
  const door = mm(spots.door || [plan.view[0], (plan.view[1] + plan.view[3]) / 2, groundOf(plan)])
  const collect = spots.collect ? mm(spots.collect) : door
  const wait = (spots.wait || []).map(mm)
  const tills = items.filter(i => i.kind === 'till')
  const people = []
  const crowd = makeCrowd(walk)
  const lines = new Map() // who stands in line where, first come first
  const guests = new Map()
  let started = false
  let active = 0
  let clock = 0

  /** At a place, as a person has it. */
  const stand = ([x, y, level]) => ({ pos: [x, y], level })
  const add = p => {
    const person = { up: 0, takes: null, ride: null, lifts: hash(p.id + ':lift') % 4 === 0, pos: [0, 0], look: [0, 1], path: [], todo: [], pause: 0, walked: 0, speed: 0, doing: null, ...p }
    people.push(person)
    return person
  }
  let crew = 0 // no two of them alike
  const uniform = id => ({ ...lookOf(id), figure: crew++, coat: null, pack: null, top: 0x2c2d3a, legs: 0x2a2b33, shoes: 0x1c1a1c, apron: accent, cap: accent })

  // The staff: one at each till, and cooks at the stations the plan names.
  const atTills = new Map()
  tills.slice(0, spots.tillStaff ?? 1).forEach((t, i) => {
    const s = standAt(t, 1, 0.3)
    atTills.set(t.id, add({ id: 'till-' + i, role: 'till', name: 'On ' + (t.name || 'the till'), screen: t.id, ...stand(walk.near(s.at)), look: s.look, home: s, ...uniform('till' + i) }))
  })
  const places = new Map() // one a thing, whoever works there
  const placeOf = i => {
    if (!places.has(i.id)) {
      const [s, here] = [cookAt(i), items.filter(o => o.level === i.level)]
      places.set(i.id, stationOf({ ...i, raised: i.raised ?? raiseOf(here, i) }, here, s, raisedAt(here, s.at)))
    }
    return places.get(i.id)
  }
  const stations = (spots.cooks || []).map(ids => ids.map(id => items.find(i => i.id === id)).filter(Boolean).map(placeOf))
  stations.filter(s => s.length).forEach((round, i) => {
    add({ id: 'cook-' + i, role: 'cook', name: 'In the kitchen', ...stand(walk.near(round[0].at)), look: round[0].look, home: round[0], round, at: 0, visits: i, tray: round.filter(s => s.tray != null).length > 1 ? round.find(s => s.tray != null) : null, ...uniform('cook' + i * 7) })
  })

  /** On to where they are going, from where they are now: to the end, or to what takes them to its level. */
  function head(p) {
    if (!p.to) return
    const leg = walk.route([...p.pos, p.level], p.to, p.lifts)
    // Nothing goes there: they are there all the same, as an order's guest must never be lost.
    if (!leg) { Object.assign(p, stand(walk.near(p.to)), { up: 0, path: [], takes: null }); if (p.arrive) p.look = p.arrive; return }
    p.path = leg.path
    p.takes = leg.lane
    p.near = Infinity
    p.since = 0
    p.tried = false
    p.slips = 0
  }
  const rides = makeRides(plan, walk, head)
  /** Someone on stairs or in a lift gets off first. */
  const go = (p, to, look = null) => { p.to = to; p.arrive = look; p.doing = null; if (!p.ride) head(p) }
  const halt = p => { p.to = null; p.path = []; p.takes = null }
  const going = p => p.path.length > 0 || !!p.takes || !!p.ride
  /** For `secs`, doing something where they stand. */
  const act = (p, doing, secs) => { p.doing = doing; p.pause = p.long = secs }
  function placeToWait() {
    const taken = [...guests.values()].map(g => g.place)
    const n = wait.findIndex((_, i) => !taken.includes(i))
    return n < 0 ? wait.length - 1 : n
  }
  /** To where they wait for their order, or beside it when more people wait than there are places. */
  const goWait = (g, place) => go(g, crowd.room(wait[place] || collect, people, g), [0.9, -0.3])

  // A line: who is first is served, the others step up behind.
  const outOf = p => { const l = lines.get(p.line?.key); if (l) l.splice(l.indexOf(p), 1); p.line = null }
  function inLine(p, key, spot) {
    outOf(p)
    if (!lines.has(key)) lines.set(key, [])
    lines.get(key).push(p)
    p.line = { key, spot, n: -1 }
    stepUp(p)
  }
  function stepUp(p) {
    const n = lines.get(p.line.key).indexOf(p)
    if (n === p.line.n) return
    p.line.n = n
    const s = p.line.spot(n)
    go(p, s.at, s.look)
  }
  const myTurn = p => !p.line || p.line.n === 0

  /** Where a guest orders: { key, tap, spot(n) }: the till or kiosk they ordered at (o.place), else a till with someone on it; n people are before them. */
  function orderAt(o) {
    const [id, back] = String(o.place || '').split(':')
    const it = items.find(i => i.id === id && ['till', 'kiosk'].includes(i.kind)) || (tills.length ? tills[hash(o.id) % Math.min(tills.length, spots.tillStaff ?? 1)] : null)
    if (it?.kind === 'kiosk') return { key: it.id + (back || ''), tap: back === 'back' ? backOf(it.id) : it.id, spot: n => standAt(it, back === 'back' ? -1 : 1, 0.5 + n * 0.75) }
    if (it) return { key: it.id, spot: n => standAt(it, -1, 0.75 + n * 0.75) }
    return { key: 'collect', spot: () => ({ at: collect, look: [0, -1] }) }
  }
  const toCollect = n => { const l = spots.collectLook || [1, 0]; return { at: [collect[0] - l[0] * n * 0.7, collect[1] - l[1] * n * 0.7, collect[2]], look: l } }

  /** Where the food stands on the counter they collect it from: { at, up } for the n-th bag, or null with no counter there. */
  const shelf = (() => {
    const { look } = toCollect(0)
    const here = items.filter(i => i.level === collect[2] && i.solid !== false)
    for (let d = 0.2; d < 1.3; d += 0.05) {
      const on = (far, x) => [0, 1].map(k => collect[k] + look[k] * far + [look[1], -look[0]][k] * x)
      const it = here.find(i => (i.z?.[0] ?? 0) < 300 && i.z?.[1] >= 700 && i.z[1] <= 1300 && inside(footprintOf(i), on(d, 0)))
      if (!it) continue
      const clear = at => inside(footprintOf(it), at) && !items.some(i => i !== it && i.level === it.level && (i.z?.[0] ?? 0) < it.z[1] + 300 && (i.z?.[1] ?? 0) > it.z[1] + 15 && inside(footprintOf(i), at))
      return [0, -0.26, 0.26, -0.52, 0.52].map(x => on(d + 0.14, x)).filter(clear).map(at => ({ at, up: (it.z[1] + (it.raised || 0)) / 1000 }))
    }
    return []
  })()

  // Those at a till a person has, waiting to say what they want: one line a till.
  const lineAt = (place, n) => {
    const it = items.find(i => i.id === place && i.kind === 'till')
    return it && standAt(it, -1, 0.75 + (n + (lines.get(place)?.length || 0)) * 0.75)
  }

  function arrive(o, there) {
    const asked = o.guest && people.find(p => p.id === 'ask:' + o.guest && !p.leaving)
    if (asked) {
      // Served: the same person, who goes on to wait for it.
      const place = placeToWait()
      Object.assign(asked, { id: o.id, name: 'Order ' + o.number, number: o.number, asks: false, waits: null, place })
      asked.todo.push(() => act(asked, 'pay', 1.2), () => { asked.paid = true; goWait(asked, place) })
      guests.set(o.id, asked)
      return asked
    }
    const place = placeToWait()
    const g = add({ id: o.id, role: 'guest', name: 'Order ' + o.number, number: o.number, place, ...lookOf(o.id), ...stand(there ? crowd.room(wait[place] || collect, people) : walk.near(door)), look: [0.4, -0.9] })
    if (!there) {
      const to = orderAt(o)
      g.hidden = true
      g.screen = to.tap || null
      g.todo = [
        () => inLine(g, to.key, to.spot), () => myTurn(g), () => act(g, to.tap ? 'tap' : 'order', 2.4), () => act(g, 'pay', 1.3),
        () => { outOf(g); g.paid = true; goWait(g, place) },
      ]
    } else g.paid = true
    guests.set(o.id, g)
    return g
  }
  function leave(g) {
    if (g.leaving) return
    g.leaving = true
    g.place = null
    g.ready = true
    const holds = [...guests.values()].map(q => q.bagAt)
    g.bagAt = shelf.find(s => !holds.includes(s)) || shelf[0] || null
    g.todo.push(() => inLine(g, 'collect', toCollect), () => myTurn(g), () => act(g, 'take', 1.4), () => { g.bag = true; g.bagAt = null; outOf(g); go(g, door) }, () => { g.gone = true })
  }

  /** At a station for a while: `task` says with what, drawn from chores.js's moves. */
  const does = (p, work, secs) => { act(p, work, secs); p.task = { at: p.round[p.at], work, secs, n: p.visits } }
  /**
   * Round the stations while there is something to cook, never at one with another; home when there isn't. What they
   * carry from one worktop to another is put down when they get there, and stays there when they go where there is no room for it.
   */
  function cook(p) {
    p.task = null
    if (p.carry && !(p.lifted && active)) { p.carry = p.lifted = false; p.tray = p.round[p.at]; does(p, 'down', HANDLE); return }
    if (!active) {
      p.doing = 'rest'
      if (p.busy) { p.busy = false; p.at = 0; go(p, p.home.at, p.home.look) }
      return
    }
    if (p.busy && !p.done) { p.done = true; p.visits += 3; const { work } = p.round[p.at]; does(p, work, secsOf(work, p.visits)); return }
    const where = q => (going(q) && q.to) || [...q.pos, q.level]
    const taken = s => people.some(q => q !== p && !q.hidden && where(q)[2] === s.at[2] && Math.hypot(...[0, 1].map(i => where(q)[i] - s.at[i])) < 0.6)
    const here = p.round[p.at]
    const free = p.round.map((_, i) => (p.at + 1 + i) % p.round.length).filter(i => !taken(p.round[i]) && (!p.lifted || (p.round[i] !== here && p.round[i].tray != null)))
    p.busy = true
    p.done = false
    if (!free.length) { p.done = true; p.doing = p.lifted ? 'hold' : 'rest'; return }
    // With something to carry, every other time it goes along to the next worktop with room for it.
    const next = p.tray === here && p.visits % 2 ? free.find(i => p.round[i] !== here && p.round[i].tray != null) : null
    if (next != null && !p.lifted) { p.lifted = true; p.carry = true; p.done = true; p.tray = null; does(p, 'lift', HANDLE); return }
    p.lifted = false
    p.at = free[0]
    const s = p.round[p.at]
    go(p, s.at, s.look)
  }

  return {
    people, guests,
    /** Where the cooks work, each once (chores.js). */
    stations: [...places.values()],
    /** The lifts and escalators as they are now (rides.js, `states`). */
    ways: rides.states,
    /** The tills a person has taken here (places): who stood there steps aside until they are given back. */
    taken(places) {
      const away = new Set(places)
      for (const [id, p] of atTills) {
        const n = people.indexOf(p)
        if (away.has(id) && n >= 0) people.splice(n, 1)
        else if (!away.has(id) && n < 0) people.push(p)
      }
    },
    /** The customers waiting at people's tills, first come first: [{ id, place }]. Told after orders(), which takes over those served. */
    asking(list) {
      const lines = new Map()
      const here = new Set()
      for (const g of list) {
        const n = lines.get(g.place) || 0
        const spot = lineAt(g.place, n)
        if (!spot) continue
        lines.set(g.place, n + 1)
        const id = 'ask:' + g.id
        here.add(id)
        const p = people.find(x => x.id === id) || add({ id, role: 'guest', asks: true, name: 'Waiting to order', ...lookOf(g.id), ...stand(walk.near(door)), look: [0.4, -0.9], hidden: true })
        const waits = g.place + ':' + n
        if (p.waits !== waits) { p.waits = waits; p.pause = 0; go(p, spot.at, spot.look) }
      }
      for (const p of people) if (p.asks && !here.has(p.id) && !p.leaving) { p.leaving = true; p.todo = [() => go(p, door), () => { p.gone = true }]; halt(p) }
    },
    /** The kitchen's orders as they are now: [{ id, number, counter, status, place, guest }]. place: the till or kiosk it was ordered at; guest: who asked for it at a person's till. */
    orders(list) {
      active = list.filter(o => o.status === 'active').length
      const seen = new Set()
      for (const o of list) {
        if (!isCounter(o)) continue
        seen.add(o.id)
        const g = guests.get(o.id)
        if (o.status === 'active' && !g) arrive(o, !started)
        else if (g && o.status !== 'active') {
          if (o.status === 'cancelled') { outOf(g); g.todo = []; g.paid = true; g.leaving = true; halt(g); g.pause = 0; g.todo.push(() => go(g, door), () => { g.gone = true }) } else leave(g)
        }
      }
      for (const [id, g] of guests) if (!seen.has(id)) leave(g)
      started = true
    },
    tick(dt) {
      clock += dt
      // One at a time through the door.
      const inside = people.filter(p => !p.hidden && !p.ride)
      for (const p of people) {
        if (!p.hidden || inside.some(q => q.level === p.level && Math.hypot(q.pos[0] - p.pos[0], q.pos[1] - p.pos[1]) < 0.7)) continue
        p.hidden = false
        inside.push(p)
      }
      for (const p of people) if (p.line && !p.hidden) stepUp(p)
      crowd.step(people, dt)
      rides.step(people, dt)
      for (const p of people) {
        if (p.hidden || going(p)) continue
        if (p.pause > 0) { p.pause -= dt; if (p.pause <= 0 && p.role !== 'cook') p.doing = null; continue }
        // A thing to do that says no is asked again: it isn't their turn yet.
        if (p.todo.length) { if (p.todo[0]() !== false) p.todo.shift(); continue }
        if (p.role === 'guest') p.doing = p.idles
        if (p.role === 'cook') cook(p)
      }
      const busyTills = new Set(people.filter(p => p.doing === 'order' || p.doing === 'pay' || p.asks).map(p => p.line?.key || String(p.waits || '').split(':')[0]))
      for (const [id, p] of atTills) p.doing = busyTills.has(id) ? 'till' : 'counter'
      for (let i = people.length - 1; i >= 0; i -= 1) if (people[i].gone) { guests.delete(people[i].id); people.splice(i, 1) }
    },
    get busy() { return rides.busy || people.some(p => going(p) || p.pause > 0 || p.todo.length) || active > 0 },
    get clock() { return clock },
  }
}
