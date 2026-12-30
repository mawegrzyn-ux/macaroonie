// What changes when one floor plan takes another's place (docs/RESTAURANT_SCENE.md
// 29): said to whoever is about to use a practice copy's layout at the live
// venue, on the page and by Pepper. Things are told apart by their id, which a
// practice copy keeps, so a thing that was moved is moved, not one gone and one new.

import { boxOf } from './edit.js'
import { thingFor } from './seats.js'
import { placesOf } from './places.js'

/** The same words for the same thing, whatever order its fields were kept in. */
const plain = v => (Array.isArray(v) ? '[' + v.map(plain).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => k + ':' + plain(v[k])).join(',') + '}'
    : JSON.stringify(v ?? null))
const same = (a, b) => plain(a) === plain(b)
// Where a thing is, apart from what it is.
const WHERE = ['at', 'spot', 'size', 'outline', 'faces', 'level', 'joins', 'z', 'lean', 'tip', 'group']
const what = i => plain(Object.fromEntries(Object.entries(i).filter(([k]) => !WHERE.includes(k))))
const tall = i => (i.z ? i.z[1] - i.z[0] : null)
const size = i => { const b = boxOf(i); return [b.wide, b.deep, tall(i)].join(' ') }
const nameOf = i => i.name || thingFor(i.kind)?.name || 'A thing'
const byId = list => new Map((list || []).map(x => [x.id, x]))

/** One list against another by id: { added, removed, both: [[was, is]] }. */
function pairs(was, is) {
  const [a, b] = [byId(was), byId(is)]
  return {
    added: [...b.values()].filter(x => !a.has(x.id)),
    removed: [...a.values()].filter(x => !b.has(x.id)),
    both: [...b.values()].filter(x => a.has(x.id)).map(x => [a.get(x.id), x]),
  }
}
const changedIn = (was, is) => { const p = pairs(was, is); return p.added.length + p.removed.length + p.both.filter(([a, b]) => !same(a, b)).length }

/**
 * { same, added, removed, moved, changed: [names of things], rooms, walls, levels:
 *   how many differ, rest: something else does (where people stand, places to look
 *   at), places: [names] new places for a device }
 * `now` may be null: no plan is saved there, so everything is new.
 */
export function comparePlans(now, next) {
  const things = pairs(now?.items, next.items)
  const kept = things.both.filter(([a, b]) => !same(a, b))
  const shifted = kept.filter(([a, b]) => what(a) === what(b) && size(a) === size(b))
  // Grouping things in the designer changes nothing that is seen.
  const seen = l => l.filter(([a, b]) => !same({ ...a, group: null }, { ...b, group: null })).map(([, b]) => nameOf(b))
  const had = new Set((now ? placesOf(now) : []).map(p => p.place))
  const out = {
    added: things.added.map(nameOf), removed: things.removed.map(nameOf),
    moved: seen(shifted), changed: seen(kept.filter(p => !shifted.includes(p))),
    rooms: changedIn(now?.rooms, next.rooms), walls: changedIn(now?.walls, next.walls), levels: changedIn(now?.levels, next.levels),
    rest: !!now && ['spots', 'looks', 'accent'].some(k => !same(now[k], next[k])),
    places: placesOf(next).filter(p => !had.has(p.place)).map(p => p.name),
  }
  return { ...out, same: !!now && !out.rest && !out.rooms && !out.walls && !out.levels && !['added', 'removed', 'moved', 'changed'].some(k => out[k].length) }
}

const MOST = 8 // names in a line
/** "Gas hob, Fryer x 2 and 3 more": the same name is said once. */
export function namesOf(list) {
  const n = new Map()
  for (const x of list) n.set(x, (n.get(x) || 0) + 1)
  const said = [...n].map(([name, k]) => (k > 1 ? name + ' x ' + k : name))
  const [some, more] = [said.slice(0, MOST), said.length - MOST]
  return more > 0 ? some.join(', ') + ' and ' + more + ' more' : some.join(', ')
}
const many = (n, one, more) => (n === 1 ? '1 ' + one : n + ' ' + more)

/** The difference in lines for a person to read; none when the two are the same. */
export function compareLines(d) {
  const built = [d.rooms && many(d.rooms, 'room', 'rooms'), d.walls && many(d.walls, 'wall', 'walls'), d.levels && many(d.levels, 'level', 'levels')].filter(Boolean)
  return [
    d.added.length && 'New: ' + namesOf(d.added) + '.',
    d.removed.length && 'Gone: ' + namesOf(d.removed) + '.',
    d.moved.length && 'Moved or turned: ' + namesOf(d.moved) + '.',
    d.changed.length && 'Changed: ' + namesOf(d.changed) + '.',
    built.length && 'Changed in the building: ' + built.join(', ') + '.',
    d.rest && 'Changed: where people stand and what can be looked at closer.',
  ].filter(Boolean)
}
