// src/services/stockWasteEvents.js
//
// Waste told to the group's rules (the trigger waste_logged in
// shared/rules.js; inventory phase 6b, widened 23 Dec 2026 by
// inventory.rule-triggers-items): an entry logged, undone or taken back by a
// reversing entry (routes/stockWaste.js, once the change is saved) and the
// till's voids marked wasted (tellVoidWaste(), after the sweep that keeps
// them: jobs/stock-voids.js). Each event names the items in it with what each
// was worth, so a rule can be about one item. `source` says how it came
// (WASTE_SOURCES in shared/rules.js): a rule that doesn't ask hears of what was
// wasted, never of an undo.
//
//   wasteEvent(entry, { source, key, day, venue, by, quantity })   entry: { venue_id,
//                    name, reason, value, items: [{ name, value }] }
//   tellVoidWaste(app, log, { tenantIds })   the till's voids kept and not told yet
//                    (stock_void_waste.told_at), told once each: { groups, voids, fired }

import { systemSql, withTenant } from '../config/db.js'
import { fireRules } from '../ai/ruleRunner.js'
import { loadWastedVoids } from './stockSvc.js'

const r2 = n => Math.round(Number(n) * 100) / 100
const pounds = v => (v == null ? '' : Math.abs(Number(v)).toFixed(2))

export function wasteEvent(e, { source = 'logged', key, day, venue = '', by = null, quantity = '' }) {
  const value = e.value == null ? null : Math.abs(Number(e.value))
  return {
    trigger: 'waste_logged', source, key, day, venue_id: e.venue_id, venue: venue || '',
    what: e.name, quantity, reason: e.reason, value: pounds(value), value_num: value, by: by || '',
    items: (e.items || []).map(i => ({ name: i.name, value: i.value == null ? null : Math.abs(Number(i.value)), words: pounds(i.value) })),
  }
}

export async function tellVoidWaste(app, log = null, { tenantIds = null } = {}) {
  const groups = tenantIds
    ? tenantIds.map(id => ({ tenant_id: id }))
    : await systemSql`SELECT DISTINCT tenant_id FROM stock_void_waste WHERE told_at IS NULL`
  const out = { groups: 0, voids: 0, fired: 0 }
  for (const { tenant_id: tenantId } of groups) {
    try {
      const events = await withTenant(tenantId, async tx => {
        // Claimed by marking them: two processes sweeping at once never both tell one.
        const mine = await tx`
          UPDATE stock_void_waste SET told_at = now() WHERE tenant_id = ${tenantId} AND told_at IS NULL
          RETURNING line_id, venue_id, at`
        if (!mine.length) return []
        const [rule] = await tx`SELECT 1 FROM pepper_rules WHERE tenant_id = ${tenantId} AND trigger = 'waste_logged' AND enabled LIMIT 1`
        if (!rule) return []
        const ids = new Set(mine.map(m => m.line_id))
        const times = mine.map(m => new Date(m.at).getTime())
        const voids = (await loadWastedVoids(tx, tenantId, {
          venueIds: [...new Set(mine.map(m => m.venue_id))], from: new Date(Math.min(...times) - 1000), to: new Date(Math.max(...times) + 1000),
        })).filter(v => ids.has(v.id))
        const itemIds = [...new Set(voids.flatMap(v => v.items.map(i => i.item_id)))]
        const [items, venues] = await Promise.all([
          itemIds.length ? tx`SELECT id, name FROM inv_items WHERE tenant_id = ${tenantId} AND id = ANY(${itemIds}::uuid[])` : [],
          tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId}`,
        ])
        const nameOf = new Map([...items, ...venues].map(r => [r.id, r.name]))
        return voids.map(v => {
          const parts = v.items.map(i => ({ name: nameOf.get(i.item_id) || 'An item', value: i.cost_per_base == null ? null : r2(i.qty_base * i.cost_per_base) }))
          const valued = parts.filter(i => i.value != null)
          return wasteEvent({ venue_id: v.venue_id, name: v.name, reason: v.reason, value: valued.length ? r2(valued.reduce((s, i) => s + i.value, 0)) : null, items: parts },
            { source: 'till_void', key: 'void:' + v.id, day: v.day, venue: nameOf.get(v.venue_id), by: v.by, quantity: String(v.qty) })
        })
      })
      out.groups++
      out.voids += events.length
      for (const e of events) out.fired += (await fireRules(app, tenantId, e, log || undefined)).filter(x => x.status === 'done').length
    } catch (err) {
      log?.warn?.({ err: err?.message, tenantId }, 'Till voids not told to a group\'s rules')
    }
  }
  return out
}
