// Several things of a floor plan at once (docs/RESTAURANT_SCENE.md 25), for the
// store designer: which are picked, and what is done to all of them together.
// Every change gives a new plan, as those of one thing do (edit.js).
//
// A group is a word its things share (`group` of an item, saved with the plan):
// a tap on one of them picks them all. One left on its own is in no group.
//
//   withGroup(plan, ids)          them, and what is in a group with any of them
//   tapped(plan, picked, hits)    what is picked after a tap on `hits` (the smallest first)
//   toggled(plan, picked, id)     one more, or one less, while several are being picked
//   boxed(plan, level, box)       what a box drawn over the plan takes
//   groupThem(plan, ids), ungroup(plan, ids)
//   moveAll(plan, ids, by, reach) { plan, lines }, turnAll(plan, ids, degrees)
//   copyAll(plan, ids)            { plan, ids }: ids null when the plan can't hold them
//   withoutAll(plan, ids)

import { againAt, boxOf, degrees, edgesOf, find, over, settled, shifted, stuck, turnTo, without } from './edit.js'
import { CUTS, onLevel } from './floor.js'
import { inside } from './shape.js'
import { MAX_THINGS } from './sizes.js'
import { spans } from './ways.js'

/** The things a thing is in a group with, itself too, by id; null when it is in none. */
export function groupOf(plan, id) {
  const group = find(plan, id)?.group
  const ids = group ? plan.items.filter(i => i.group === group).map(i => i.id) : []
  return ids.length > 1 ? ids : null
}
export function withGroup(plan, ids) {
  const all = new Set(ids.flatMap(id => groupOf(plan, id) || [id]))
  return plan.items.filter(i => all.has(i.id)).map(i => i.id)
}
/** They are one group, all of it and nothing else. */
export const isGroup = (plan, ids) => ids.length > 1 && groupOf(plan, ids[0])?.length === ids.length && groupOf(plan, ids[0]).every(id => ids.includes(id))

/**
 * A tap picks a thing with its group, a second tap that one alone. More taps on
 * the same spot go through what is under it, and begin again.
 */
export function tapped(plan, picked, hits) {
  if (!hits.length) return []
  const at = picked.length === 1 ? hits.indexOf(picked[0]) : -1
  if (at < 0) {
    const first = picked.length > 1 && hits.find(id => picked.includes(id))
    return first && isGroup(plan, picked) ? [first] : withGroup(plan, [hits[0]])
  }
  const next = hits[at + 1]
  if (!next) return withGroup(plan, [hits[0]])
  return groupOf(plan, picked[0])?.includes(next) ? [next] : withGroup(plan, [next])
}
export function toggled(plan, picked, id) {
  const its = withGroup(plan, [id])
  // The rest of its group joins one that was picked alone.
  return its.every(i => picked.includes(i)) ? picked.filter(i => !its.includes(i)) : [...new Set([...picked, ...its])]
}

/** What shapes the building: a box round some tables doesn't take the door behind them. */
const building = item => CUTS.has(item.kind) || spans(item) || item.kind === 'void'
/** The things of a level with their middle in a box [x1, y1, x2, y2], with their groups: doors, windows, stairs and lifts only when there is nothing else in it. */
export function boxed(plan, level, [x1, y1, x2, y2]) {
  const found = onLevel(plan, level).items.filter(i => { const [x, y] = boxOf(i).mid; return x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && y >= Math.min(y1, y2) && y <= Math.max(y1, y2) })
  const things = found.filter(i => !building(i))
  return withGroup(plan, (things.length ? things : found).map(i => i.id))
}

// ── Groups ───────────────────────────────────────────────────────

function newGroup(plan, taken = []) {
  const names = new Set([...plan.items.map(i => i.group), ...taken])
  let n = 1
  while (names.has('group-' + n)) n += 1
  return 'group-' + n
}
export function groupThem(plan, ids) {
  if (ids.length < 2) return plan
  const group = newGroup(plan)
  return { ...plan, items: plan.items.map(i => (ids.includes(i.id) ? { ...i, group } : i)) }
}
export function ungroup(plan, ids) {
  return { ...plan, items: plan.items.map(i => { if (!i.group || !ids.includes(i.id)) return i; const { group: _, ...rest } = i; return rest }) }
}
/** Copies of things, before they go on the plan: in groups of their own, not in those they were copied from. */
export function freshGroups(plan, items) {
  const fresh = new Map()
  for (const { group } of items) if (group && !fresh.has(group)) fresh.set(group, newGroup(plan, [...fresh.values()]))
  return items.map(i => (i.group ? { ...i, group: fresh.get(i.group) } : i))
}

// ── All of them together ─────────────────────────────────────────

const all = (plan, ids) => plan.items.filter(i => ids.includes(i.id))
/** [left, top, right, bottom] round all of them. */
export function edgesRound(items) {
  const e = items.map(edgesOf)
  return [0, 1, 2, 3].map(k => Math[k < 2 ? 'min' : 'max'](...e.map(v => v[k])))
}
/** Every one of them in the plan as `change` gives it, then what stands on a counter as high as the one that is under it now. */
function changed(plan, ids, change) {
  const next = { ...plan, items: plan.items.map(i => (ids.includes(i.id) ? change(i) : i)) }
  const levels = new Map()
  const on = level => { if (!levels.has(level)) levels.set(level, onLevel(next, level)); return levels.get(level) }
  return { ...next, items: next.items.map(i => (ids.includes(i.id) ? settled(on(i.level), i) : i)) }
}

/** All of them by [dx, dy] millimetres, as they stand to each other. The box round them sticks to what is near; an axis they don't move on stays. */
export function moveAll(plan, ids, [dx, dy], reach = 0) {
  const items = all(plan, ids)
  if (!items.length) return { plan, lines: [] }
  const e = edgesRound(items)
  const { by, lines } = stuck(onLevel(plan, items[0].level), new Set(ids), [e[0] + dx, e[1] + dy, e[2] + dx, e[3] + dy], reach)
  const go = [dx && dx + by[0], dy && dy + by[1]]
  return { plan: changed(plan, ids, i => shifted(i, ...go)), lines: lines.filter(l => (l.x != null ? dx : dy)) }
}

/** The middle they are turned about: of all their middles, which a turn doesn't move. */
function middleOf(items) {
  const mids = items.map(i => boxOf(i).mid)
  return [0, 1].map(k => mids.reduce((n, m) => n + m[k], 0) / mids.length)
}
/** All of them turned by so many degrees to the left (as `faces` counts) about their middle. */
export function turnAll(plan, ids, by) {
  const items = all(plan, ids)
  if (!items.length || !by) return plan
  const [mx, my] = middleOf(items)
  const a = by * Math.PI / 180
  const turned = items.reduce((p, i) => turnTo(p, i.id, degrees(i) + by), plan)
  // y runs down the sheet: a turn to the left there is plus here (turnTo()).
  const to = new Map(items.map(i => { const [x, y] = boxOf(i).mid; const [dx, dy] = [x - mx, y - my]; return [i.id, [mx + dx * Math.cos(a) + dy * Math.sin(a), my - dx * Math.sin(a) + dy * Math.cos(a)]] }))
  return changed(turned, ids, i => { const { mid } = boxOf(i); const [x, y] = to.get(i.id); return shifted(i, x - mid[0], y - mid[1]) })
}

/** The same again beside them: right, left, below or above, where most of it is in a room and least on other things. */
export function copyAll(plan, ids) {
  const items = all(plan, ids)
  if (!items.length || plan.items.length + items.length > MAX_THINGS) return { plan, ids: null }
  const [x1, y1, x2, y2] = edgesRound(items)
  const levels = new Map(items.map(i => [i.level, onLevel(plan, i.level)]))
  const wrong = by => items.filter(i => i.solid !== false).reduce((n, i) => {
    const { rooms, items: others } = levels.get(i.level)
    const there = shifted(i, ...by)
    const [a, b, c, d] = edgesOf(there)
    const out = ![[a + 1, b + 1], [c - 1, b + 1], [c - 1, d - 1], [a + 1, d - 1]].every(p => rooms.some(r => inside(r.outline, p)))
    return n + (out ? 2 : others.some(o => o.solid !== false && over(there, o)) ? 1 : 0)
  }, 0)
  const ways = [[x2 - x1, 0], [x1 - x2, 0], [0, y2 - y1], [0, y1 - y2]].map(by => ({ by, wrong: wrong(by) }))
  const { by } = ways.reduce((a, b) => (b.wrong < a.wrong ? b : a))
  let next = plan
  const made = items.map(i => { const { plan: p, id } = againAt(next, i, ...by); next = p; return id })
  // Whole groups stay groups, new ones; a part of one is in none.
  const groups = freshGroups(plan, items.map((i, k) => ({ id: made[k], group: groupOf(plan, i.id)?.every(id => ids.includes(id)) ? i.group : undefined })))
  const of = new Map(groups.filter(g => g.group).map(g => [g.id, g.group]))
  return { plan: { ...next, items: next.items.map(i => (of.has(i.id) ? { ...i, group: of.get(i.id) } : i)) }, ids: made }
}

export const withoutAll = (plan, ids) => ids.reduce(without, plan)
