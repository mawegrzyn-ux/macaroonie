// src/services/itemMerges.js
//
// Which inventory items were merged into which (inv_items.merged_into,
// migration 410), for whatever reads an item's history: a merged item's
// counts, deliveries, waste and sales stay its own, and count for the item it
// became from the merge on. The merge itself is services/itemMergeSvc.js; the
// stock ledger's part is loadStockMoves() (services/stockSvc.js).
//
//   itemMerges(tx, tenantId)       every merge, oldest first: [{ from, to, at,
//                                  from_name, to_name, by }]
//   withMerged(merges, itemIds)    the items with everything ever merged into them
//   nowItem(merges, itemId, at)    what an item had become at a moment (left out: now)

export async function itemMerges(tx, tenantId) {
  const rows = await tx`
    SELECT i.id AS "from", i.merged_into AS "to", i.merged_at AS at, i.merged_by AS by, i.name AS from_name, k.name AS to_name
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
