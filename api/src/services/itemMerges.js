// src/services/itemMerges.js
//
// Which inventory items were merged into which (inv_items.merged_into,
// migration 410), for whatever reads an item's history: a merged item's
// counts, deliveries, waste and sales stay its own, and count for the item it
// became from the merge on. The merge itself is services/itemMergeSvc.js; the
// stock ledger's part is loadStockMoves() (services/stockSvc.js).
//
//   itemMerges(tx, tenantId)       every merge, oldest first: [{ from, to, at,
//                                  from_name, to_name, by, uses }]
//   withMerged(merges, itemIds)    the items with everything ever merged into them
//   nowItem(merges, itemId, at)    what an item had become at a moment (left out: now)
//   usesOf(recipeLines, rules, from, keep)   what named an item, kept at its merge (merged_uses)
//   ctxBefore(merges)              (ctx, at) -> the cost engine's ctx with recipes and option rules
//                                  naming the items they named at `at`: for breaking in a sale, a
//                                  void or waste from before a merge

export async function itemMerges(tx, tenantId) {
  const rows = await tx`
    SELECT i.id AS "from", i.merged_into AS "to", i.merged_at AS at, i.merged_by AS by, i.merged_uses AS uses, i.name AS from_name, k.name AS to_name
      FROM inv_items i JOIN inv_items k ON k.id = i.merged_into AND k.tenant_id = i.tenant_id
     WHERE i.tenant_id = ${tenantId} AND i.merged_into IS NOT NULL
     ORDER BY i.merged_at, i.id`
  return rows.map(r => ({ ...r }))
}

export function withMerged(merges, itemIds) {
  const all = new Set(itemIds)
  for (let grew = true; grew;) {
    grew = false
    for (const m of merges) if (all.has(m.to) && !all.has(m.from)) { all.add(m.from); grew = true }
  }
  return [...all]
}

export function nowItem(merges, itemId, at = null) {
  const T = at == null ? Infinity : new Date(at).getTime()
  let id = itemId
  // A merged item is never merged again, so each is followed once.
  for (let m; (m = merges.find(x => x.from === id)) && T > new Date(m.at).getTime();) id = m.to
  return id
}

/** A line's amount as a mark, to tell the merged item's lines from the kept item's where a recipe or a rule had both. */
const mark = l => Number(l.qty) + '|' + String(l.unit || '').toLowerCase()

/**
 * What named an item at its merge: { recipes: { recipe id: true, or its lines' marks where the
 * recipe had the kept item too }, rules: { rule id: { item, swap, also: true | marks } } }.
 * recipeLines: every line of the recipes that used it; rules: the option rules that named it.
 */
export function usesOf(recipeLines, rules, fromId, keepId) {
  const which = lines => (lines.some(l => l.item_id === keepId) ? lines.filter(l => l.item_id === fromId).map(mark) : true)
  const byRecipe = new Map()
  for (const l of recipeLines) byRecipe.set(l.recipe_id, [...(byRecipe.get(l.recipe_id) || []), l])
  return {
    recipes: Object.fromEntries([...byRecipe].map(([id, lines]) => [id, which(lines)])),
    rules: Object.fromEntries(rules.map(r => {
      const also = (r.also || []).some(l => l?.item_id === fromId)
      return [r.id, { item: r.item_id === fromId, swap: r.swap_item_id === fromId, ...(also ? { also: which(r.also) } : {}) }]
    })),
  }
}

/** Lines naming the kept item, back on the merged one where they were (which: true for all of them, else their marks). */
function linesBack(lines, which, m) {
  const left = which === true ? null : [...which]
  return lines.map(l => {
    if (l?.item_id !== m.to) return l
    if (left) {
      const i = left.indexOf(mark(l))
      if (i < 0) return l
      left.splice(i, 1)
    }
    return { ...l, item_id: m.from }
  })
}

function undone(ctx, m) {
  const kept = ctx.items.get(m.to)
  const uses = m.uses || {}
  const items = new Map(ctx.items)
  // Its units went to the kept item, so it is measured as that one is.
  if (kept) items.set(m.from, { ...kept, id: m.from, name: m.from_name })
  const recipes = new Map(ctx.recipes)
  for (const [id, which] of Object.entries(uses.recipes || {})) {
    const r = recipes.get(id)
    if (r) recipes.set(id, { ...r, lines: linesBack(r.lines || [], which, m) })
  }
  const rules = (ctx.rules || []).map(r => {
    const u = uses.rules?.[r.id]
    if (!u) return r
    return {
      ...r, item_id: u.item && r.item_id === m.to ? m.from : r.item_id, swap_item_id: u.swap && r.swap_item_id === m.to ? m.from : r.swap_item_id,
      also: u.also ? linesBack(r.also || [], u.also, m) : r.also,
    }
  })
  return { ...ctx, items, recipes, rules, _memo: new Map() }
}

/** Whoever sold a dish before a merge used the merged item: (ctx, at) -> ctx as its recipes named items then. One per ctx, kept. */
export function ctxBefore(merges) {
  const newest = [...merges].reverse()
  const made = new Map() // ctx -> [ctx with the newest n merges undone]
  return (ctx, at) => {
    const t = new Date(at).getTime()
    let n = 0
    while (n < newest.length && new Date(newest[n].at).getTime() >= t) n++
    if (!n) return ctx
    if (!made.has(ctx)) made.set(ctx, [ctx])
    const list = made.get(ctx)
    while (list.length <= n) list.push(undone(list[list.length - 1], newest[list.length - 1]))
    return list[n]
  }
}
