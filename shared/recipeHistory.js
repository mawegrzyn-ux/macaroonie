// shared/recipeHistory.js
//
// Recipe history (inventory.recipe-cost-history, migration 379): what a
// recipe was on a past day, from the versions the database keeps in
// recipe_versions (one each time what it costs by changes: kind, what it
// makes, portions, loss, status, in use and its lines). A version's content
// has loadRecipes()'s shape for those fields, so the cost engine
// (shared/costing.js) reads a recipe at a moment as it reads one now.
//
//   recipesAt(current, versions, at, { strict })
//       -> { recipes: Map id -> recipe as it was, unknown: [ids], added: [ids] }
//       Each recipe that exists now, as its latest version at `at` (before
//       it with strict). A recipe whose first kept version is the one
//       migration 379 made (seeded) and which existed at `at` is taken as
//       that version and listed in unknown: its earlier changes weren't
//       kept. A recipe made after `at` is listed in added and left out, or
//       with later: 'first' taken as its first version (why_cost_changed: a
//       dish given a recipe since is compared on the recipe it was first given).
//   versionChanges(before, after, names) -> [{ kind, what, text }]
//       What changed from one version (or recipe) to another, in words:
//       lines added, taken out or changed (quantity, unit, yield), and the
//       recipe's own fields. names: { items: Map|object id -> name,
//       recipes: Map|object id -> name }.
//   changeSplit(costThen, costMid, costNow)
//       -> { change, from_recipes, from_prices }: a change in cost split into
//       what recipe changes did (then's recipe to today's, at then's prices)
//       and what supplier prices did (today's recipe, then's prices to
//       today's). The two add up to the change. null where a side is.
//   VERSION_FIELDS, VERSION_KEEP

export const VERSION_FIELDS = ['kind', 'yield_qty', 'yield_unit', 'portions', 'loss_pct', 'status', 'is_active', 'variant_of']
// How many versions the recipe page shows (the newest).
export const VERSION_KEEP = 50

const time = t => (t instanceof Date ? t.getTime() : new Date(t).getTime())
const get = (m, k) => (m == null || k == null ? undefined : m instanceof Map ? m.get(k) : m[k])
const r6 = n => Math.round(n * 1e6) / 1e6
const num = v => (v == null ? null : Number(v))
const same = (a, b) => (a == null && b == null) || (a != null && b != null && String(a) === String(b))
const qtyText = n => (n == null ? '' : String(Math.round(Number(n) * 10000) / 10000))

/** A version's content made into a recipe: today's row with the version's fields and lines. */
export function asRecipe(current, content) {
  const c = content || {}
  const out = { ...current }
  for (const f of VERSION_FIELDS) if (f in c) out[f] = c[f]
  // Line ids aren't kept (a save writes its lines afresh): each gets one from its place.
  out.lines = (c.lines || []).map((l, i) => ({
    id: 'v' + i, recipe_id: current.id, sort_order: l.sort_order ?? 0, item_id: l.item_id ?? null,
    sub_recipe_id: l.sub_recipe_id ?? null, qty: num(l.qty), unit: l.unit, yield_pct: num(l.yield_pct), note: null,
  }))
  return out
}

/** Versions grouped by recipe, oldest first. */
function byRecipe(versions) {
  const map = new Map()
  for (const v of versions || []) {
    if (!map.has(v.recipe_id)) map.set(v.recipe_id, [])
    map.get(v.recipe_id).push(v)
  }
  for (const list of map.values()) list.sort((a, b) => time(a.valid_from) - time(b.valid_from))
  return map
}

export function recipesAt(current, versions = [], at, { strict = false, later = 'leave' } = {}) {
  const T = time(at)
  const then = t => (strict ? time(t) < T : time(t) <= T)
  const all = byRecipe(versions)
  const recipes = new Map()
  const unknown = []
  const added = []
  for (const [id, r] of current instanceof Map ? current : Object.entries(current || {})) {
    const list = all.get(id) || []
    const kept = list.filter(v => then(v.valid_from)).at(-1)
    if (kept) { recipes.set(id, asRecipe(r, kept.content)); continue }
    const existed = r.created_at == null || then(r.created_at)
    if (!existed) {
      added.push(id)
      // later 'first': taken as its first version (a dish's cost then on the recipe it was first given).
      if (later === 'first') recipes.set(id, list.length ? asRecipe(r, list[0].content) : r)
      continue
    }
    // Existed then, but its first kept version is later: the one the migration made (or none at all).
    recipes.set(id, list.length ? asRecipe(r, list[0].content) : r)
    unknown.push(id)
  }
  return { recipes, unknown, added }
}

function lineKey(l) {
  return l.item_id ? 'i:' + l.item_id : 's:' + l.sub_recipe_id
}

function lineName(l, names) {
  return (l.item_id ? get(names?.items, l.item_id) : get(names?.recipes, l.sub_recipe_id)) || (l.item_id ? 'an item' : 'a prep recipe')
}

function amount(l) {
  return qtyText(l.qty) + ' ' + (l.unit || '')
}

const FIELD_WORDS = {
  kind: 'Kind', yield_qty: 'Makes', yield_unit: 'Makes in', portions: 'Portions', loss_pct: 'Cooking loss',
  status: 'Status', is_active: 'In use', variant_of: 'Variation of',
}

function fieldText(f, v) {
  if (v == null || v === '') return 'none'
  if (f === 'is_active') return v ? 'yes' : 'no'
  if (f === 'loss_pct') return qtyText(v) + '%'
  if (f === 'yield_qty' || f === 'portions') return qtyText(v)
  if (f === 'variant_of') return 'another recipe'
  return String(v)
}

export function versionChanges(before, after, names = {}) {
  const out = []
  if (!after) return out
  if (!before) return [{ kind: 'new', what: null, text: 'Made' }]
  for (const f of VERSION_FIELDS) {
    if (f === 'variant_of') continue
    const b = before[f]
    const a = after[f]
    const changed = f === 'yield_qty' || f === 'portions' || f === 'loss_pct' ? num(b) !== num(a) && !(b == null && a == null) : !same(b, a)
    if (changed) out.push({ kind: 'field', what: f, text: `${FIELD_WORDS[f]} ${fieldText(f, b)} to ${fieldText(f, a)}` })
  }
  // Lines matched by what they use; the same item twice is matched in order.
  const left = new Map()
  for (const l of before.lines || []) {
    const k = lineKey(l)
    if (!left.has(k)) left.set(k, [])
    left.get(k).push(l)
  }
  for (const l of after.lines || []) {
    const k = lineKey(l)
    const was = left.get(k)?.shift()
    const name = lineName(l, names)
    if (!was) { out.push({ kind: 'added', what: name, text: `Added ${amount(l).trim()} ${name}` }); continue }
    const bits = []
    if (num(was.qty) !== num(l.qty) || !same(was.unit, l.unit)) bits.push(`${amount(was).trim()} to ${amount(l).trim()}`)
    if (num(was.yield_pct) !== num(l.yield_pct)) bits.push(`yield ${was.yield_pct == null ? 'the item\'s' : qtyText(was.yield_pct) + '%'} to ${l.yield_pct == null ? 'the item\'s' : qtyText(l.yield_pct) + '%'}`)
    if (bits.length) out.push({ kind: 'changed', what: name, text: `${name}: ${bits.join(', ')}` })
  }
  for (const rest of left.values()) {
    for (const l of rest) {
      const name = lineName(l, names)
      out.push({ kind: 'removed', what: name, text: `Took out ${amount(l).trim()} ${name}` })
    }
  }
  return out
}

export function changeSplit(costThen, costMid, costNow) {
  const ok = v => v != null && Number.isFinite(Number(v))
  return {
    change: ok(costThen) && ok(costNow) ? r6(costNow - costThen) : null,
    from_recipes: ok(costThen) && ok(costMid) ? r6(costMid - costThen) : null,
    from_prices: ok(costMid) && ok(costNow) ? r6(costNow - costMid) : null,
  }
}
