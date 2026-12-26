// The people in the restaurant scene (docs/RESTAURANT_SCENE.md). Nobody here
// is invented by a timer: a guest is there because an order is, and leaves
// when the kitchen says it is done; the cooks work while there is something
// to cook. makeCast() is told the kitchen's orders and moves everyone; the
// page draws them (admin/src/components/scene/three/person.js).

import { frameOf } from './frame.js'

const SPEED = 1.5 // metres a second
const SKINS = [0xf0c49a, 0xd9a273, 0xa8714a, 0x7a4c30, 0xf6d5b3]
const HAIR = [0x2b2028, 0x5a3825, 0xa8682f, 0xd9b36a, 0x3b3b46, 0x8d3b2d]
const TOPS = [0xd2493a, 0x3f6fb0, 0xe7b44e, 0x7a5aa8, 0xe8e2d2, 0x2f9e8f, 0xd97aa0, 0x4b5a6a]
const LEGS = [0x2f3a55, 0x4a4a55, 0x6b5a48, 0x27303f]

const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
const one = (list, n) => list[n % list.length]
const lookOf = id => { const h = hash(id); return { skin: one(SKINS, h), hair: one(HAIR, h >>> 4), top: one(TOPS, h >>> 9), legs: one(LEGS, h >>> 14), long: !!((h >>> 18) & 1) } }

/** Where someone stands to use a thing, and the way they look then. */
export function standAt(item, side = 1, reach = 0.42) {
  const f = frameOf(item)
  const out = f.size[1] / 2 + reach
  return { at: [f.mid[0] + f.n[0] * out * side, f.mid[1] + f.n[1] * out * side], look: [-f.n[0] * side, -f.n[1] * side] }
}

const isOnline = o => /^(web|gf)-/.test(o.id)
/** Someone stands at the counter for this order: not a table's, not an online one. */
const isCounter = o => o.counter && !isOnline(o)

export function makeCast(plan, walk, { accent = 0x1f7a4c } = {}) {
  const items = plan.items || []
  const mm = p => p.map(v => v / 1000)
  const spots = plan.spots || {}
  const door = mm(spots.door || [plan.view[0], (plan.view[1] + plan.view[3]) / 2])
  const collect = spots.collect ? mm(spots.collect) : door
  const wait = (spots.wait || []).map(mm)
  const tills = items.filter(i => i.kind === 'till')
  const people = []
  const guests = new Map()
  let started = false
  let active = 0
  let clock = 0

  const add = p => {
    const person = { pos: [0, 0], look: [0, 1], path: [], todo: [], pause: 0, step: 0, ...p }
    people.push(person)
    return person
  }
  const uniform = id => ({ ...lookOf(id), top: 0x2c2d3a, apron: accent, cap: accent })

  // The staff: one at each till, and cooks at the stations the plan names.
  const atTills = new Map()
  tills.slice(0, spots.tillStaff ?? 1).forEach((t, i) => {
    const s = standAt(t, 1, 0.3)
    atTills.set(t.id, add({ id: 'till-' + i, role: 'till', name: 'On ' + (t.name || 'the till'), pos: walk.near(s.at), look: s.look, home: s, ...uniform('till' + i) }))
  })
  const stations = (spots.cooks || []).map(ids => ids.map(id => items.find(i => i.id === id)).filter(Boolean).map(i => standAt(i, 1, 0.34)))
  stations.filter(s => s.length).forEach((round, i) => {
    add({ id: 'cook-' + i, role: 'cook', name: 'In the kitchen', pos: walk.near(round[0].at), look: round[0].look, home: round[0], round, at: 0, ...uniform('cook' + i * 7) })
  })

  const go = (p, to, look = null) => { p.path = walk.path(p.pos, to); p.arrive = look }
  function placeToWait() {
    const taken = [...guests.values()].map(g => g.place)
    const n = wait.findIndex((_, i) => !taken.includes(i))
    return n < 0 ? wait.length - 1 : n
  }

  /** Where a guest orders: at the till or kiosk they ordered at (o.place), else at a till with someone on it. */
  function orderAt(o) {
    const [id, back] = String(o.place || '').split(':')
    const it = items.find(i => i.id === id && ['till', 'kiosk'].includes(i.kind))
    if (it?.kind === 'kiosk') return standAt(it, back === 'back' ? -1 : 1, 0.5)
    if (it) return standAt(it, -1, 0.75)
    return tills.length ? standAt(tills[hash(o.id) % Math.min(tills.length, spots.tillStaff ?? 1)], -1, 0.75) : { at: collect, look: [0, -1] }
  }

  // Those at a till a person has, waiting to say what they want: one line a till.
  const lineAt = (place, n) => {
    const it = items.find(i => i.id === place && i.kind === 'till')
    return it && standAt(it, -1, 0.75 + n * 0.75)
  }

  function arrive(o, there) {
    const asked = o.guest && people.find(p => p.id === 'ask:' + o.guest && !p.leaving)
    if (asked) {
      // Served: the same person, who goes on to wait for it.
      const place = placeToWait()
      Object.assign(asked, { id: o.id, name: 'Order ' + o.number, number: o.number, asks: false, waits: null, place })
      asked.todo.push(() => { asked.pause = 1 }, () => { asked.paid = true; go(asked, wait[place] || collect, [0.9, -0.3]) })
      guests.set(o.id, asked)
      return asked
    }
    const till = orderAt(o)
    const place = placeToWait()
    const spot = wait[place] || collect
    const g = add({ id: o.id, role: 'guest', name: 'Order ' + o.number, number: o.number, place, ...lookOf(o.id), pos: there ? walk.near(spot) : walk.near(door), look: [0.4, -0.9] })
    if (!there) {
      g.todo = [
        () => go(g, till.at, till.look), () => { g.pause = 1.6 }, () => { g.paid = true; go(g, spot, [0.9, -0.3]) },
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
    g.todo.push(() => go(g, collect, spots.collectLook || [1, 0]), () => { g.pause = 1.2 }, () => { g.bag = true; go(g, door) }, () => { g.gone = true })
  }

  return {
    people, guests,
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
        const p = people.find(x => x.id === id) || add({ id, role: 'guest', asks: true, name: 'Waiting to order', ...lookOf(g.id), pos: walk.near(door), look: [0.4, -0.9] })
        const waits = g.place + ':' + n
        if (p.waits !== waits) { p.waits = waits; p.pause = 0; go(p, spot.at, spot.look) }
      }
      for (const p of people) if (p.asks && !here.has(p.id) && !p.leaving) { p.leaving = true; p.todo = [() => go(p, door), () => { p.gone = true }]; p.path = [] }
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
          if (o.status === 'cancelled') { g.todo = []; g.paid = true; g.leaving = true; g.todo.push(() => go(g, door), () => { g.gone = true }) } else leave(g)
        }
      }
      for (const [id, g] of guests) if (!seen.has(id)) leave(g)
      started = true
    },
    tick(dt) {
      clock += dt
      for (const p of people) {
        if (p.path.length) {
          let left = SPEED * dt
          while (left > 0 && p.path.length) {
            const [tx, ty] = p.path[0]
            const [dx, dy] = [tx - p.pos[0], ty - p.pos[1]]
            const d = Math.hypot(dx, dy)
            if (d > 1e-4) p.look = [dx / d, dy / d]
            if (d <= left) { p.pos = [tx, ty]; p.path.shift(); left -= d } else { p.pos = [p.pos[0] + dx / d * left, p.pos[1] + dy / d * left]; left = 0 }
          }
          p.step += dt
          if (!p.path.length) { p.step = 0; if (p.arrive) p.look = p.arrive }
          continue
        }
        if (p.pause > 0) { p.pause -= dt; continue }
        if (p.todo.length) { p.todo.shift()(); continue }
        if (p.role === 'cook') {
          // Round the stations while there is something to cook, home when there isn't.
          if (active) { p.at = (p.at + 1) % p.round.length; p.busy = true; const s = p.round[p.at]; go(p, s.at, s.look); p.pause = 2.4 + (hash(p.id + p.at) % 10) / 5 } else if (p.busy) { p.busy = false; p.at = 0; go(p, p.home.at, p.home.look) }
        }
      }
      for (let i = people.length - 1; i >= 0; i -= 1) if (people[i].gone) { guests.delete(people[i].id); people.splice(i, 1) }
    },
    get busy() { return people.some(p => p.path.length || p.pause > 0 || p.todo.length) || active > 0 },
    get clock() { return clock },
  }
}
