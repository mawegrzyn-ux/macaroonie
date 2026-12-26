// shared/recipePacks.js
//
// Recipe packs a franchisor passes to its franchisees (inventory.franchisor-recipes,
// docs/INVENTORY.md 5.7): the rules both sides go by, with no database and no ids of
// another group. A pack's content is
//   { name, about, recipes: [{ key, name, kind, category, yield_qty, yield_unit, portions,
//     loss_pct, shelf_life_hours, method, photo, lines: [{ item | prep, qty, unit, base_qty,
//     yield_pct, note }] }], items: [{ key, name, base_unit, yield_pct, each_weight_g }] }
// where item and prep are keys (packKey() in services/recipePackLinks.js), photo the
// picture's hash, and base_qty what the line is in the item's base unit.
//
//   cleanText(s, { lines })   text from another group: control, hidden and direction characters out
//   recipeOf(content, key)    one recipe on its own, its lines naming their items (kept as taken)
//   prepsUnder(content, key)  the keys of the prep recipes under it, deepest first
//   packChanges(was, now, content)   what the pack changed, in words
//   writtenOf(recipe)         a recipe as it is, to tell later what its owner changed
//   ownChanges(written, recipe, names, itemNow)   what they changed since, in words (merges followed)
//   itemSeen(packItem, own)   both sides of a match as they were: the match holds while it is the same
//   suggestItem(packItem, items)   the one item of exactly its name and kind of unit, or null
//   itemNotes(packItem, own)  { yields, each }: what differs between the two and must be said
//   lineOnItem(line, packItem, own)   { qty, unit, problem }: the amount for their item
//   textFlags(content, { suppliers })   words that look like a supplier, a price, an allergen claim or a file's address
//   keptShelfLife(own, pack)  the shorter of the two
//   packedName(name, packName, taken)   the name it gets beside a recipe already called that

import { toBase } from './costing.js'
import { UNITS } from './procurement.js'
import { versionChanges } from './recipeHistory.js'
import { STANDARD_ALLERGENS } from './menuTags.js'

export const PACK_MAX_RECIPES = 200
export const CODE_DAYS = 14
/** What the franchisee reads before accepting, and the franchisor beside its links: one sentence for both. */
export const SEEN_BY_THEM = 'They see your group\'s name, the day you accepted, and if the link ends. Not which recipes you take, what you change, or anything else of yours.'

// Control characters, zero-width and direction marks, soft hyphens and the byte order mark.
const HIDDEN = new RegExp('[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\u00ad\\u034f\\u061c\\u115f\\u1160\\u17b4\\u17b5\\u180e\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\u2800\\u3164\\ufe00-\\ufe0f\\ufeff\\uffa0\\ufff9-\\ufffb]|[\\u{e0000}-\\u{e0fff}]', 'gu')

export function cleanText(s, { lines = false } = {}) {
  if (s == null) return null
  const text = String(s).replace(/\r\n?/g, '\n').replace(HIDDEN, '')
  return (lines ? text : text.replace(/[\n\t]+/g, ' ')).trim() || null
}

const lower = s => String(s ?? '').trim().toLowerCase()
const norm = s => lower(s).replace(/\s+/g, ' ')
const num = v => (v == null ? null : Number(v))
const near = (a, b) => a != null && b != null && Math.abs(a - b) <= Math.max(1e-4, Math.abs(b) * 1e-6)

export function recipeOf(content, key) {
  const r = content.recipes.find(x => x.key === key)
  if (!r) return null
  const items = new Map(content.items.map(i => [i.key, i]))
  const recipes = new Map(content.recipes.map(x => [x.key, x.name]))
  return { ...r, lines: r.lines.map(l => (l.item ? { ...l, name: items.get(l.item).name, base_unit: items.get(l.item).base_unit, item_yield: items.get(l.item).yield_pct } : { ...l, name: recipes.get(l.prep) })) }
}

export function prepsUnder(content, key) {
  const by = new Map(content.recipes.map(r => [r.key, r]))
  const out = new Set()
  const walk = (k, path) => {
    for (const l of by.get(k)?.lines || []) {
      if (!l.prep || out.has(l.prep) || path.includes(l.prep)) continue
      walk(l.prep, [...path, l.prep])
      out.add(l.prep)
    }
  }
  walk(key, [key])
  return [...out]
}

const hoursText = h => (h == null ? 'not said' : h + (h === 1 ? ' hour' : ' hours'))

/** What isn't in a kept version (shared/recipeHistory.js): the method, how long it keeps, line notes. */
function moreChanges(was, now) {
  const out = []
  if ((was.shelf_life_hours ?? null) !== (now.shelf_life_hours ?? null)) out.push('Keeps for ' + hoursText(was.shelf_life_hours) + ' to ' + hoursText(now.shelf_life_hours))
  if ((was.method || '') !== (now.method || '')) out.push(!was.method ? 'A method was added' : !now.method ? 'The method was taken out' : 'The method changed')
  const notes = r => JSON.stringify(r.lines.filter(l => l.note).map(l => [l.item || l.item_id || l.prep || l.sub_recipe_id, l.note]))
  if (notes(was) !== notes(now)) out.push('A note beside an ingredient changed')
  return out
}

// A pack's recipe with versionChanges()'s line shape. An item the franchisor renamed is another line: its name is all the franchisee can go by.
const comparable = r => ({ ...r, lines: r.lines.map(l => ({ ...l, item_id: l.item ? l.item + '|' + l.name : null, sub_recipe_id: l.prep || null })) })
const namesIn = (...recipes) => {
  const items = new Map(), preps = new Map()
  for (const r of recipes) for (const l of r.lines) (l.item ? items : preps).set(l.item ? l.item + '|' + l.name : l.prep, l.name)
  return { items, recipes: preps }
}

/** A unit of the franchisor's own given another size (a bunch: 40 g, now 50 g): the line reads the same and isn't. */
function resized(was, now) {
  const left = [...was.lines]
  return now.lines.flatMap(l => {
    const i = left.findIndex(x => x.item && x.item === l.item && num(x.qty) === num(l.qty) && x.unit === l.unit)
    if (i < 0) return []
    const [x] = left.splice(i, 1)
    return near(num(x.base_qty), num(l.base_qty)) && x.base_unit === l.base_unit ? []
      : [`${l.name}: ${l.qty} ${l.unit} was ${x.base_qty} ${x.base_unit}, now ${l.base_qty} ${l.base_unit}`]
  })
}

/** How much of an item is usable, changed on the item: no line says so, and what it costs and takes off stock moves. */
function usable(was, now) {
  const before = new Map(was.lines.filter(l => l.item && l.yield_pct == null).map(l => [l.item, l]))
  const seen = new Set()
  return now.lines.flatMap(l => {
    const b = l.item && l.yield_pct == null && !seen.has(l.item) ? before.get(l.item) : null
    if (!b || near(num(b.item_yield), num(l.item_yield))) return []
    seen.add(l.item)
    return [`${l.name}: ${b.item_yield}% of it is usable before, ${l.item_yield}% now`]
  })
}

/** was, now: recipeOf() results. Nothing said: it is the same recipe. */
export function packChanges(was, now) {
  const out = []
  if (was.name !== now.name) out.push('Called ' + was.name + ' before')
  out.push(...versionChanges(comparable(was), comparable(now), namesIn(was, now)).map(c => c.text), ...resized(was, now), ...usable(was, now), ...moreChanges(was, now))
  if ((was.photo || null) !== (now.photo || null)) out.push(!was.photo ? 'A photo was added' : !now.photo ? 'The photo was taken out' : 'The photo changed')
  return out
}

const WRITTEN = ['name', 'kind', 'yield_qty', 'yield_unit', 'portions', 'loss_pct', 'shelf_life_hours', 'method', 'photo_url']
export const writtenOf = r => ({
  ...Object.fromEntries(WRITTEN.map(k => [k, r[k] ?? null])),
  lines: r.lines.map(l => ({
    item_id: l.item_id || null, sub_recipe_id: l.sub_recipe_id || null, qty: num(l.qty), unit: l.unit, yield_pct: num(l.yield_pct), note: l.note || null,
  })),
})

export function ownChanges(written, recipe, names, itemNow = id => id, yieldNow = () => null) {
  // An item merged into another since is the other, and the merge writes the merged item's usable part on
  // the line where the two differ: nobody edited the recipe. yieldNow(id): that item's usable part.
  const was = {
    ...written,
    lines: written.lines.map(l => {
      const to = l.item_id ? itemNow(l.item_id) : null
      const pinned = to !== l.item_id && l.yield_pct == null && recipe.lines.some(x => x.item_id === to && near(num(x.yield_pct), num(yieldNow(l.item_id)) ?? 100))
      return { ...l, item_id: to, yield_pct: pinned ? num(yieldNow(l.item_id)) ?? 100 : l.yield_pct }
    }),
  }
  const now = writtenOf(recipe)
  const out = [...versionChanges(was, now, names).map(c => c.text), ...moreChanges(was, now)]
  if ((was.photo_url || null) !== (now.photo_url || null)) out.push('The photo changed')
  return out
}

const side = i => [i.name, i.base_unit, num(i.yield_pct) ?? 100, num(i.each_weight_g)]
export const itemSeen = (packItem, own) => JSON.stringify([side(packItem), own.id, side(own)])

const kindOf = i => UNITS[i.base_unit]?.kind

export function suggestItem(packItem, items) {
  const hits = items.filter(i => norm(i.name) === norm(packItem.name))
  return hits.length === 1 && kindOf(hits[0]) === kindOf(packItem) ? hits[0] : null
}

export function itemNotes(packItem, own) {
  const yields = { pack: num(packItem.yield_pct) ?? 100, mine: num(own.yield_pct) ?? 100 }
  const each = { pack: num(packItem.each_weight_g), mine: num(own.each_weight_g) }
  const counted = packItem.base_unit === 'each' && own.base_unit === 'each'
  return {
    yields: near(yields.pack, yields.mine) ? null : yields,
    each: counted && !(each.pack != null && near(each.pack, each.mine)) ? each : null,
  }
}

/**
 * A pack line's amount for the franchisee's item: as the pack has it when their
 * item gives that unit the same size, else what it comes to in the pack's base
 * unit. A unit whose size can't be compared (their eggs are counted, the
 * pack's weighed) is taken as written when their item knows it.
 */
export function lineOnItem(line, packItem, own) {
  const mine = toBase(line.qty, line.unit, own)
  const same = toBase(line.base_qty, packItem.base_unit, own)
  if (mine.base != null && (same.base == null || near(mine.base, same.base))) return { qty: line.qty, unit: line.unit, problem: null }
  if (same.base != null) return { qty: line.base_qty, unit: packItem.base_unit, problem: null }
  return {
    qty: null, unit: null,
    problem: own.name + ' has no size for ' + (UNITS[packItem.base_unit]?.label || packItem.base_unit) + ', which the pack measures ' + packItem.name + ' in: give it one on Items and prices, or pick another item',
  }
}

const CLAIMS = /\b(free[ -]from|\w{1,30}[ -]free|allergen|allergy|allergic|vegan|vegetarian|halal|kosher|may contain|suitable for|gf|df)\b/i
const PRICE = /(£|€|\$)\s?\d|\b\d+([.,]\d+)?\s?(gbp|eur|usd|pence)\b/i
const FILE = /\/uploads\/|https?:\/\//i
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function textFlags(content, { suppliers = [] } = {}) {
  const known = suppliers.map(s => String(s || '').trim()).filter(s => s.length > 2)
  const supplier = known.length ? new RegExp('(^|[^\\p{L}\\p{N}])(' + known.map(escape).join('|') + ')($|[^\\p{L}\\p{N}])', 'iu') : null
  const allergen = new RegExp('\\b(' + STANDARD_ALLERGENS.flatMap(a => lower(a.label).split(/[^a-z]+/)).filter(w => w.length > 3).join('|') + ')\\b.{0,20}\\b(free|none|no)\\b|\\b(no|without)\\b.{0,20}\\b(allergens?|nuts?|gluten|milk|eggs?)\\b', 'i')
  const out = []
  const look = (where, text) => {
    if (!text) return
    const what = [supplier?.test(text) && 'a supplier\'s name', PRICE.test(text) && 'a price', (CLAIMS.test(text) || allergen.test(text)) && 'an allergen or diet claim', FILE.test(text) && 'a web or file address'].filter(Boolean)
    if (what.length) out.push({ where, what: what.join(', '), text: text.length > 160 ? text.slice(0, 160) + '...' : text })
  }
  look('The pack\'s name', content.name)
  look('About the pack', content.about)
  for (const i of content.items) look('Item', i.name)
  for (const r of content.recipes) {
    look('Recipe name', r.name)
    look(r.name + ', category', r.category)
    look(r.name + ', method', r.method)
    for (const l of r.lines) { look(r.name + ', note', l.note); look(r.name + ', unit', l.unit) }
  }
  return out
}

export const keptShelfLife = (own, pack) => (own == null ? pack ?? null : pack == null ? own : Math.min(own, pack))

/** taken: names in use. "Green curry" beside one of theirs is "Green curry (Core menu)", then "(Core menu 2)". */
export function packedName(name, packName, taken) {
  const used = new Set([...taken].map(norm))
  if (!used.has(norm(name))) return name
  for (let n = 1; ; n++) {
    const end = ' (' + packName.slice(0, 80) + (n > 1 ? ' ' + n : '') + ')'
    const full = name.slice(0, 200 - end.length) + end
    if (!used.has(norm(full))) return full
  }
}
