// Changing the levels of a floor plan (docs/RESTAURANT_SCENE.md 12), for the
// store designer: each change gives a new plan. Levels are kept by how high
// they are; one that goes in or changes places moves those over it (or under
// it, below the street) so that no two are in each other.

import { isWallPiece } from './piece.js'
import { GROUND, MAX_LEVELS, SLAB, groundOf, levelOf } from './levels.js'
import { holds } from './sizes.js'
import { freshGroups } from './several.js'
import { hangFrom, thingOf } from './things.js'
import { isWay, leastLevels, settleWays, spans } from './ways.js'

const idFor = plan => { const ids = new Set(plan.levels.map(l => l.id)); let n = 1; while (ids.has('level-' + n)) n += 1; return 'level-' + n }
const ORDINALS = ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor', 'Fifth floor']
function nameFor(plan, up) {
  const names = new Set(plan.levels.map(l => l.name.toLowerCase()))
  const over = plan.levels.filter(l => l.up >= 0).length
  const wants = up ? ORDINALS.slice(Math.max(1, over)) : ['Basement', 'Lower basement']
  return wants.find(n => !names.has(n.toLowerCase())) || Array.from({ length: 40 }, (_, i) => 'Level ' + (i + 1)).find(n => !names.has(n.toLowerCase()))
}
/** Lamps and what else hangs, under their ceilings as these are now: only of levels whose height isn't what it `was`. */
function hungAgain(plan, was) {
  const moved = new Map(plan.levels.filter(l => was.levels.some(o => o.id === l.id && o.high !== l.high)).map(l => [l.id, l.high]))
  if (!moved.size) return plan
  return { ...plan, items: plan.items.map(i => { const thing = moved.has(i.level) && thingOf(i); return thing && thing.on === 'ceiling' && i.z ? { ...i, z: hangFrom(thing, i.z, moved.get(i.level)) } : i }) }
}
const MEZZANINE = 2700 // over the floor it is in the room of
const byHeight = levels => [...levels].sort((a, b) => a.up - b.up)
const freshIds = (plan, list, all) => { const ids = new Set(all.map(i => i.id)); return new Map(list.map(i => { const stem = i.id.replace(/-\d+$/, ''); let n = 1; while (ids.has(stem + '-' + n)) n += 1; ids.add(stem + '-' + n); return [i.id, stem + '-' + n] })) }

/** What of one level is put on another: its rooms and walls, and with `things` what stands there but the ways between levels. */
function copied(plan, from, to, things) {
  const make = (list, all) => { const here = list.filter(i => i.level === from && !spans(i)); const ids = freshIds(plan, here, all); return here.map(i => ({ ...i, id: ids.get(i.id), level: to })) }
  return { ...plan, rooms: [...plan.rooms, ...make(plan.rooms, plan.rooms)], walls: [...plan.walls, ...make(plan.walls, plan.walls)], items: things ? [...plan.items, ...freshGroups(plan, make(plan.items, plan.items))] : plan.items }
}

/** A level over all the others (`where` 'over'), under them ('under'), or half way up one's room ('mezzanine', over `beside`): { plan, id }. */
export function addLevel(plan, where, { beside = groundOf(plan), empty = false } = {}) {
  if (plan.levels.length >= MAX_LEVELS) return { plan, id: null }
  const id = idFor(plan)
  const [low, top] = [plan.levels[0], plan.levels.at(-1)]
  let level = { id, high: GROUND.high }
  let { levels } = plan
  if (where === 'mezzanine') {
    const under = levelOf(plan, beside)
    const up = under.up + MEZZANINE
    level = { ...level, name: plan.levels.some(l => l.name === 'Mezzanine') ? nameFor(plan, true) : 'Mezzanine', up, high: 2400 }
    // What is over it makes room for it, and the room it is in is high enough to hold it.
    const by = Math.max(0, up + level.high + SLAB - (levels[levels.indexOf(under) + 1]?.up ?? Infinity))
    // Below the street it is the room that goes deeper: the ground floor stays where it is.
    const deep = under.up < 0
    if (deep) level.up -= by
    levels = levels.map(l => ({ ...l, ...(l === under ? { high: Math.max(l.high, MEZZANINE + level.high) } : {}), up: deep ? (l.up <= under.up ? l.up - by : l.up) : l.up > under.up ? l.up + by : l.up }))
  } else if (where === 'under') level = { ...level, name: nameFor(plan, false), up: Math.min(low.up, 0) - GROUND.high - SLAB }
  else level = { ...level, name: nameFor(plan, true), up: top.up + top.high + SLAB }
  const next = hungAgain({ ...plan, levels: byHeight([...levels, level]) }, plan)
  const from = where === 'under' ? low.id : where === 'mezzanine' ? beside : top.id
  const made = settleWays(empty ? next : copied(next, from, id, false))
  return holds(made) ? { plan: made, id } : { plan, id: null }
}

/** The same again over all of them, with its things but not the stairs and lifts. */
export function copyLevel(plan, id) {
  const { plan: next, id: to } = addLevel(plan, 'over', { empty: true })
  if (!to) return { plan, id: null }
  const was = levelOf(plan, id)
  const names = new Set(plan.levels.map(l => l.name))
  const name = ['', ' 2', ' 3', ' 4', ' 5'].map(n => (was.name + ' copy').slice(0, 38) + n).find(n => !names.has(n)) || levelOf(next, to).name
  const again = copied({ ...next, levels: next.levels.map(l => (l.id === to ? { ...l, name, high: was.high } : l)) }, id, to, true)
  return holds(again) ? { plan: again, id: to } : { plan, id: null }
}

/** Its name, how high its rooms are, or how high its floor is (`up`). A floor stays 30 cm or more over the one below. */
export function changeLevel(plan, id, patch) {
  let levels = plan.levels.map(l => (l.id === id ? { ...l, ...patch } : l))
  const at = levels.findIndex(l => l.id === id)
  if (patch.up != null) {
    const [under, over] = [levels[at - 1], levels[at + 1]]
    const up = Math.max(under ? under.up + 300 : -Infinity, Math.min(over ? over.up - 300 : Infinity, patch.up))
    levels = levels.map(l => (l.id === id ? { ...l, up } : l))
  }
  return settleWays({ ...plan, levels })
}

/** Its rooms' height with the floors over it moved as much, so that the gap between them stays. */
export function growLevel(plan, id, high) {
  const was = levelOf(plan, id)
  const by = high - was.high
  // Under the street it is this floor that goes down, not those over it that go up.
  const levels = plan.levels.map(l => (l.id === id ? { ...l, high, up: was.up < 0 ? l.up - by : l.up } : was.up < 0 ? (l.up < was.up ? { ...l, up: l.up - by } : l) : l.up > was.up ? { ...l, up: l.up + by } : l))
  if (levels.some((l, i) => i && l.up - levels[i - 1].up < 300)) return plan
  const walls = plan.walls.map(w => (w.level === id && w.z?.[1] > high ? { ...w, z: [w.z[0], Math.max(w.z[0], high)] } : w))
  const items = plan.items.map(i => (isWallPiece(i) && i.level === id && i.z[1] > high && i.z[0] < high - 50 ? { ...i, z: [i.z[0], high] } : i))
  return settleWays(hungAgain({ ...plan, levels, walls, items }, plan))
}

/** The levels in another order, from the bottom up: stacked again, the place at the street staying at 0. */
export function orderLevels(plan, ids) {
  const was = plan.levels
  if (ids.length !== was.length || !ids.every(id => levelOf(plan, id))) return plan
  const street = was.findIndex(l => l.id === groundOf(plan))
  const levels = ids.map(id => ({ ...levelOf(plan, id) }))
  levels[street].up = was[street].up
  for (let i = street + 1; i < levels.length; i += 1) levels[i].up = levels[i - 1].up + levels[i - 1].high + SLAB
  for (let i = street - 1; i >= 0; i -= 1) levels[i].up = levels[i + 1].up - levels[i].high - SLAB
  return settleWays({ ...plan, levels })
}

/** How many things go with a level: { rooms, things, ways } (ways: those that only join it to one other). */
export function whatIsOn(plan, id) {
  const goes = plan.items.filter(i => spans(i) && i.joins.includes(id) && i.joins.length === leastLevels(i))
  const ways = goes.filter(isWay).length
  return { rooms: plan.rooms.filter(r => r.level === id).length, things: plan.items.filter(i => !spans(i) && i.level === id).length + goes.length - ways, ways }
}

/** A level taken off with all that is on it. A lift that stops at two others stays, and a food lift that opens on another. The last one stays too. */
export function removeLevel(plan, id) {
  if (plan.levels.length < 2 || !plan.rooms.some(r => r.level !== id)) return plan
  const left = list => list.filter(i => i.level !== id)
  const items = plan.items.filter(i => (spans(i) ? i.joins.filter(j => j !== id).length >= leastLevels(i) : i.level !== id)).map(i => (spans(i) ? { ...i, joins: i.joins.filter(j => j !== id) } : i))
  const kept = new Set(items.map(i => i.id))
  const s = plan.spots || {}
  // Where people stood on it is worked out again, all of it: half of it would be a queue with no till.
  const lost = [s.door, s.collect, ...(s.wait || [])].some(p => p?.[2] === id) || (s.cooks || []).flat().some(c => !kept.has(c))
  // With the ground floor gone, the one nearest to the street is it.
  const stay = plan.levels.filter(l => l.id !== id)
  const down = groundOf(plan) === id ? stay.find(l => l.id === groundOf({ levels: stay })).up : 0
  const levels = down ? stay.map(l => ({ ...l, up: l.up - down })) : stay
  return settleWays({ ...plan, levels, rooms: left(plan.rooms), walls: left(plan.walls), looks: left(plan.looks || []), items, spots: lost ? { auto: true } : s })
}
