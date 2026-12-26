// shared/gloriafoodMapping.js
//
// The item mapping for GloriaFood (inventory.gloriafood-usage, migration
// 413): its orders name their dishes and options only, so what each is on our
// menus is a rule by name (gloriafood_map_rules). The rule itself is the item
// mapping's own, mapCheck() in shared/itemMapping.js: an order is given to it
// as a check whose refs are the names. A dish with no rule is never guessed:
// it stays "not mapped", takes nothing off stock and is listed. An option with
// no rule keeps its words, which usageOf() matches within the mapped dish's own
// options as it does an online order's, and names when they match none.
//
//   gfDishRef(name), gfOptionRef(group, name)   the names as rules know them
//   gfRules(rows)          gloriafood_map_rules rows as mapCheck()'s rules
//   mapGfItems(items, { venueId, rules, ours })   an order's items (the stored
//                          jsonb): [{ index, name, qty, total_pence, state,
//                          rule_id, dishes: [{ dish_id, qty, share, options }] }]
//                          share: pence of the item's total, adding up to it
//   gfPence(order)         (pence) -> { sales_pence, net_pence }: a dish's part
//                          of what the order took after its discounts, and that
//                          less its part of the order's tax
//   gfTakes({ rung_up_on_till, other_till })   'yes' | 'no' | 'ask': whether the
//                          venue's GloriaFood orders take stock off themselves

import { mapCheck, normaliseRule } from './itemMapping.js'

const clean = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const SEP = '\u001f'

export const gfDishRef = name => clean(name).slice(0, 200)
export const gfOptionRef = (group, name) => clean(group).slice(0, 200) + SEP + clean(name).slice(0, 200)

export const GF_ACTIONS = { map: 'On the menu', ignore: 'Not a sale', keep: 'Kept as sold' }

/** The kept rules in the item mapping's shape (exact, ignore or keep, by ref). */
export function gfRules(rows) {
  return (rows || []).map(r => normaliseRule({
    id: r.id, kind: r.action === 'map' ? 'exact' : r.action, venue_id: r.venue_id ?? null,
    item_ref: r.what === 'dish' ? r.ref : null, option_ref: r.what === 'option' ? r.ref : null,
    target_item_id: r.target_item_id ?? null, target_combo_id: r.target_combo_id ?? null, target_option_ids: r.target_option_ids || [],
  }))
}

export function mapGfItems(items, { venueId = null, rules = [], ours = null } = {}) {
  const list = Array.isArray(items) ? items : []
  const lines = []
  const optionOf = new Map() // modifier line id -> the option as GloriaFood wrote it
  list.forEach((d, i) => {
    lines.push({ id: 'd' + i, line_kind: 'item', parent_id: null, item_ref: gfDishRef(d.name), name: d.name || '', qty: Number(d.qty) || 1, net_pence: Math.round(Number(d.total_pence) || 0) })
    ;(Array.isArray(d.options) ? d.options : []).forEach((o, j) => {
      if (!String(o?.name || '').trim()) return
      const id = 'd' + i + 'o' + j
      optionOf.set(id, o)
      lines.push({ id, line_kind: 'modifier', parent_id: 'd' + i, option_ref: gfOptionRef(o.group, o.name), name: o.name, qty: Number(o.qty) || 1, net_pence: 0 })
    })
  })
  const mapped = new Map(mapCheck({ venue_id: venueId, lines }, rules, { ours }).map(r => [r.id, r]))
  return list.map((d, i) => {
    const r = mapped.get('d' + i)
    const qty = Number(d.qty) || 1
    const out = { index: i, name: String(d.name || 'A dish'), qty, total_pence: Math.round(Number(d.total_pence) || 0), state: r.state, rule_id: r.rule_id, dishes: [] }
    if (r.state !== 'mapped') return out
    const kids = [...optionOf].filter(([id]) => id.startsWith('d' + i + 'o'))
    // An option no rule decides keeps its words; one ignored or kept as sold says nothing.
    const words = kids.filter(([id]) => mapped.get(id).state === 'note').map(([, o]) => ({ group: o.group ?? null, label: o.name, qty: Number(o.qty) || 1 }))
    const main = { dish_id: r.combo_id || r.item_id, qty, share: 0, options: [] }
    out.dishes.push(main)
    for (const p of r.parts) {
      const times = Number(optionOf.get(p.source_line_id)?.qty) || 1
      if (p.role === 'dish') { out.dishes.push({ dish_id: p.item_id, qty: qty * times, share: p.net_pence, options: [] }); continue }
      main.share += p.net_pence
      if (p.role === 'option') main.options.push({ option_id: p.option_id, ...(times === 1 ? {} : { qty: times }) })
    }
    main.options.push(...words)
    return out
  })
}

/**
 * How an order's dishes share what it took: GloriaFood's sub-total is its
 * dishes after discounts, and its tax is on the sub-total with the delivery
 * and service fees (in its totals, as Cash-up's Totals excluding tax reads it).
 */
export function gfPence(order = {}) {
  const n = k => Number(order[k]) || 0
  const items = n('items_pence')
  const known = items > 0 && (n('subtotal_pence') > 0 || n('discount_pence') > 0)
  const scale = known ? Math.min(1, Math.max(0, n('subtotal_pence') / items)) : 1
  const base = n('subtotal_pence') + n('delivery_fee_pence') + n('service_fee_pence')
  const tax = base > 0 ? Math.min(0.5, Math.max(0, n('tax_pence') / base)) : 0
  return pence => {
    const sales = Math.round((Number(pence) || 0) * scale)
    return { sales_pence: sales, net_pence: Math.round(sales * (1 - tax)) }
  }
}

export function gfTakes({ rung_up_on_till = null, other_till = false } = {}) {
  if (rung_up_on_till === true) return 'no'
  if (rung_up_on_till === false) return 'yes'
  return other_till ? 'ask' : 'yes'
}
