// src/services/gloriafoodMappingSvc.js
//
// GloriaFood through the item mapping (inventory.gloriafood-usage, migration
// 413): what each dish of a GloriaFood order is on our menus, by the group's
// rules (gloriafood_map_rules) and the item mapping's own rule for them
// (shared/gloriafoodMapping.js over mapCheck()). Worked out when an order is
// read, never written on it, so a rule changes every order it fits; which days
// of stock a rule reaches is usage's (a closed period never changes: D9,
// services/stockUsageSvc.js).
//
//   gloriaMapper(tx, tenantId, venueIds)   { takes(venueId), typeOf(venueId, order), items(venueId, order) }
//                          for reading orders: whether the venue's orders take
//                          stock off themselves (gfTakes()), the order type of
//                          one, and its dishes with what each took
//   loadGloriaRules(tx, tenantId), otherTills(tx, tenantId, venueIds)
//   gloriaThings(tx, tenantId, { venueId })   the page: each dish and option of
//                          the last RECENT_DAYS days' orders with its state, and
//                          a suggested match for one with no rule
//   source                 'gloriafood', or 'delivery_apps' (migration 449):
//                          Deliveroo's and Just Eat's names, with rules of their own
//   gloriaFoodTypes(), GF_TYPES   which of our order types each of GloriaFood's
//                          is (the kitchen's and usage's one rule)

import { countsInRecon, TYPE_LABELS as GF_TYPE_LABELS } from '../../../shared/gloriafood.js'
import { gfDishRef, gfOptionRef, gfRules, gfPence, gfTakes, mapGfItems } from '../../../shared/gloriafoodMapping.js'
import { asNamedOrder, appTakes } from '../../../shared/deliveryApps.js'
import { matchIndex, matchThing } from '../../../shared/itemMatch.js'
import { dishMap, matchOptions } from '../../../shared/costing.js'
import { menusFor } from './dishCostSvc.js'
import { loadOurs, venueOurs, RECENT_DAYS } from './itemMappingSvc.js'

// The names an order type is matched by for each GloriaFood order type when
// Store tech hasn't picked one (pos_settings.kds_gloriafood_types).
const GF_TYPE_NAMES = {
  pickup:            ['collection', 'take out', 'takeaway'],
  delivery:          ['delivery'],
  dine_in:           ['eat in', 'dine in'],
  order_ahead:       ['collection', 'take out', 'takeaway'],
  table_reservation: ['eat in', 'dine in'],
}
export const GF_TYPES = Object.keys(GF_TYPE_LABELS)

/**
 * Which of the tenant's order types each GloriaFood order type goes to:
 * { [gloriafood type]: order type id | null }. A type Store tech picked (or
 * set to none) stays; one it left out is matched by name.
 */
export async function gloriaFoodTypes(tx, tenantId, saved = {}) {
  const types = await tx`SELECT id, name, is_active FROM order_types WHERE tenant_id = ${tenantId} ORDER BY sort_order, name`
  const out = {}
  for (const k of GF_TYPES) {
    if (saved && Object.hasOwn(saved, k)) {
      out[k] = types.some(t => t.id === saved[k]) ? saved[k] : null
      continue
    }
    const active = types.filter(t => t.is_active)
    const hit = (GF_TYPE_NAMES[k] || []).map(n => active.find(t => t.name.trim().toLowerCase() === n)).find(Boolean)
    out[k] = hit?.id || null
  }
  return { map: out, names: Object.fromEntries(types.map(t => [t.id, t.name])) }
}

export const MAP_SOURCES = { gloriafood: 'GloriaFood', delivery_apps: 'Deliveroo and Just Eat' }

export async function loadGloriaRules(tx, tenantId, source = 'gloriafood') {
  return tx`
    SELECT id, venue_id, what, ref, name, group_name, action, target_item_id, target_combo_id, target_option_ids, created_by, updated_at
      FROM gloriafood_map_rules WHERE tenant_id = ${tenantId} AND source = ${source} ORDER BY created_at, id`
}

/** Venue ids that have another till's sales coming in (a venue linked to a connection that isn't paused). */
export async function otherTills(tx, tenantId, venueIds = null) {
  const rows = await tx`
    SELECT DISTINCT l.venue_id FROM pos_connection_venues l JOIN pos_connections c ON c.id = l.connection_id AND c.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND c.status <> 'paused' ${venueIds ? tx`AND l.venue_id = ANY(${venueIds}::uuid[])` : tx``}`
  return new Set(rows.map(r => r.venue_id))
}

export async function gloriaMapper(tx, tenantId, venueIds, { source = 'gloriafood' } = {}) {
  const apps = source === 'delivery_apps'
  const [rows, links, tills, settings] = await Promise.all([
    loadGloriaRules(tx, tenantId, source),
    tx`SELECT venue_id, rung_up_on_till FROM ${tx(apps ? 'delivery_app_links' : 'gloriafood_venue_links')} WHERE tenant_id = ${tenantId} AND venue_id = ANY(${venueIds}::uuid[])`,
    otherTills(tx, tenantId, venueIds),
    tx`SELECT venue_id, kds_gloriafood_types FROM pos_settings WHERE tenant_id = ${tenantId} AND venue_id = ANY(${venueIds}::uuid[])`,
  ])
  const rules = gfRules(rows)
  const ours = rules.length ? (await loadOurs(tx, tenantId)).ctx : null
  const types = new Map()
  for (const v of venueIds) types.set(v, (await gloriaFoodTypes(tx, tenantId, (!apps && settings.find(s => s.venue_id === v)?.kds_gloriafood_types) || {})).map)
  const takes = venueId => apps ? appTakes(links.find(l => l.venue_id === venueId)) : gfTakes({ rung_up_on_till: links.find(l => l.venue_id === venueId)?.rung_up_on_till ?? null, other_till: tills.has(venueId) })
  return {
    takes,
    typeOf: (venueId, order) => types.get(venueId)?.[order?.order_type] ?? null,
    items(venueId, order) {
      const pence = gfPence(order)
      return mapGfItems(order.items, { venueId, rules, ours }).map(d => ({ ...d, ...pence(d.total_pence), dishes: d.dishes.map(x => ({ ...x, ...pence(x.share) })) }))
    },
  }
}

/** A match (shared/itemMatch.js) as a rule's targets, or null: an option is one of ours or a dish, never a deal. */
function targetsOf(what, t) {
  if (what === 'option') {
    if (t.combo_id) return null
    return t.item_id ? { target_item_id: t.item_id, target_combo_id: null, target_option_ids: [] } : { target_item_id: null, target_combo_id: null, target_option_ids: t.option_ids.slice(0, 1) }
  }
  return { target_item_id: t.combo_id ? null : t.item_id, target_combo_id: t.combo_id || null, target_option_ids: t.combo_id ? [] : t.option_ids || [] }
}

/** The apps' orders that count, of the last RECENT_DAYS days, as named orders. */
async function appOrders(tx, tenantId, venueId) {
  const rows = await tx`
    SELECT venue_id, source, service, items, subtotal_pence, discount_pence, total_pence FROM delivery_app_orders
     WHERE tenant_id = ${tenantId} AND kind = 'sale' AND placed_at >= now() - make_interval(days => ${RECENT_DAYS})
       ${venueId ? tx`AND venue_id = ${venueId}` : tx``}`
  return rows.map(r => asNamedOrder(r.source, r))
}

/**
 * Every dish and option of the last RECENT_DAYS days' GloriaFood orders that
 * count, at a venue or every one: { days, dishes, options }, most sold first.
 * Each { what, ref, name, group_name, qty, sales_pence, venue_ids, state,
 * rule, suggestion: { label, reason, targets } | null }. The state is under
 * the rules at the venue asked for (the group's own when none is). An option
 * with no rule whose words are those of the mapped dish's own option is found by
 * them (by_words), so it needs none.
 */
export async function gloriaThings(tx, tenantId, { venueId = null, source = 'gloriafood' } = {}) {
  const [orders, rules] = await Promise.all([
    source === 'delivery_apps' ? appOrders(tx, tenantId, venueId) : tx`SELECT venue_id, status, source, items, items_pence, subtotal_pence, discount_pence, tax_pence, delivery_fee_pence, service_fee_pence
         FROM gloriafood_orders WHERE tenant_id = ${tenantId} AND accepted_at >= now() - make_interval(days => ${RECENT_DAYS})
          ${venueId ? tx`AND venue_id = ${venueId}` : tx``}`,
    loadGloriaRules(tx, tenantId, source),
  ])
  const ruleAt = (what, ref) => rules.find(r => r.what === what && r.ref === ref && venueId && r.venue_id === venueId)
    || rules.find(r => r.what === what && r.ref === ref && !r.venue_id) || null
  const things = new Map()
  const put = (what, ref, seed) => things.get(what + ref) || things.set(what + ref, { what, ref, qty: 0, sales_pence: 0, venue_ids: [], ...seed }).get(what + ref)
  const onDishes = new Map() // option ref -> the dishes' refs it was ordered with
  for (const o of orders.filter(countsInRecon)) {
    const pence = gfPence(o)
    for (const d of Array.isArray(o.items) ? o.items : []) {
      const dref = gfDishRef(d.name)
      if (!dref) continue
      const n = Number(d.qty) || 1
      const t = put('dish', dref, { name: d.name, group_name: null })
      t.qty += n
      t.sales_pence += pence(d.total_pence).sales_pence
      if (!t.venue_ids.includes(o.venue_id)) t.venue_ids.push(o.venue_id)
      for (const x of Array.isArray(d.options) ? d.options : []) {
        if (!String(x?.name || '').trim()) continue
        const ref = gfOptionRef(x.group, x.name)
        const p = put('option', ref, { name: x.name, group_name: x.group || null })
        p.qty += n * (Number(x.qty) || 1)
        if (!p.venue_ids.includes(o.venue_id)) p.venue_ids.push(o.venue_id)
        onDishes.set(ref, (onDishes.get(ref) || new Set()).add(dref))
      }
    }
  }
  const [mine, menus] = await Promise.all([venueOurs(tx, tenantId, venueId), menusFor(tx, tenantId, 'draft')])
  const dishes = dishMap(menus)
  const index = matchIndex({ dishes: mine.dishes, options: mine.options })
  const menuOf = new Map(mine.dishes.map(d => [d.id, d.menu]))
  const byWords = t => {
    // As usage finds it (matchOptions()), on every dish it was ordered with.
    const on = [...(onDishes.get(t.ref) || [])].map(r => dishes.get(ruleAt('dish', r)?.target_item_id))
    return on.length > 0 && on.every(d => d && matchOptions(d, [{ group: t.group_name, label: t.name }]).options.length === 1)
  }
  const list = [...things.values()].map(t => {
    const rule = ruleAt(t.what, t.ref)
    const words = !rule && t.what === 'option' && byWords(t)
    let suggestion = null
    if (!rule && !words) {
      const m = matchThing({ kind: t.what === 'dish' ? 'item' : 'option', name: t.name, values: [], sku: null, barcode: null, price_pence: null, category: '' }, index)
      const best = m.candidates.map(c => {
        const menu = menuOf.get(c.target.item_id || c.target.combo_id)
        return { label: c.label + (menu ? ' (' + menu + ')' : ''), reason: c.reason, score: c.score, targets: targetsOf(t.what, c.target) }
      }).find(c => c.targets)
      suggestion = best ? { ...best, sure: !!m.auto } : null
    }
    return { ...t, state: rule ? (rule.action === 'map' ? 'mapped' : rule.action === 'ignore' ? 'ignored' : 'kept') : words ? 'by_words' : 'unmapped', rule, suggestion }
  }).sort((a, b) => b.sales_pence - a.sales_pence || b.qty - a.qty || a.name.localeCompare(b.name))
  return { days: RECENT_DAYS, dishes: list.filter(t => t.what === 'dish'), options: list.filter(t => t.what === 'option') }
}
