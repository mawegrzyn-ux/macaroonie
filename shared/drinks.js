// shared/drinks.js
//
// Whether a sold dish is food, a drink or retail goods, for food cost % and
// drink cost % apart (inventory.drink-cost, migration 405), plain ESM for the
// API, the admin and the tests. The one rule (CLAUDE.md rule 12).
//
// The catalogue's type says food and drink, retail goods or a service
// (shared/catalogue.js itemType()); it can't tell food from drink. So a dish
// is a drink when its menu section is one: what the group ticked for the
// section (costing_settings.drink_sections, Menu margins, Drinks), else what
// the section's name says ("Wine", "Hot drinks"), else its menu's ("Drinks
// menu"). A meal deal goes by its own section, drinks in it included.
//
// An inventory item has no kind of its own: what sales took of it is counted
// by the dishes that used it (stock_usage_days.kinds), and its actual usage is
// shared out the same way (kindShares()), so both sides of a cost % cover the
// same sales: a lemon used half in curries and half in cocktails is half and half.
//
//   SALE_KINDS                               { food, drink, goods }, in words
//   looksLikeDrinks(section, menu)           what the names say
//   drinkSections(rows)                      the group's own ticks, Map section id -> boolean
//   isDrinkSection({ id, title, menu }, ticks)   the rule above
//   saleKind(row)                            a dish_cost_days row's kind; null for a service
//   kindShares(kinds, usual)                 { food, drink, goods } adding up to 1
//   addKinds(into, qty, kinds)               a usage's quantity added to each kind as it was used, below zero too

export const SALE_KINDS = { food: 'Food', drink: 'Drink', goods: 'Retail goods' }

const DRINK = /\b(drinks?|beverages?|beers?|ales?|lagers?|ciders?|wines?|champagnes?|prosecco|cocktails?|mocktails?|spirits?|liqueurs?|gins?|rums?|vodkas?|whisk(?:e)?ys?|sodas?|juices?|smoothies|milkshakes?|coffees?|teas?|softs)\b/i
// A name that says food too is food: "Food and drink", "Beer snacks", "Afternoon tea".
const FOOD = /\b(food|snacks?|bites|platters?|desserts?|cakes?|pastries|sandwiches|breakfasts?|lunch(?:es)?|dinners?|meals?|deals?|(?:afternoon|cream|high) teas?)\b/i

const says = text => (!text || !DRINK.test(text) ? null : !FOOD.test(text))

/** Whether a section's name, else its menu's, says it holds drinks. */
export function looksLikeDrinks(section, menu = null) {
  return says(section) ?? says(menu) ?? false
}

/** The group's own ticks (costing_settings.drink_sections) as a Map section id -> boolean. */
export function drinkSections(rows) {
  if (rows instanceof Map) return rows
  return new Map((Array.isArray(rows) ? rows : []).filter(r => r?.section_id && typeof r.drink === 'boolean').map(r => [r.section_id, r.drink]))
}

/** Whether a menu section ({ id, title, menu }) holds drinks: the group's tick, else its name, else its menu's. */
export function isDrinkSection({ id = null, title = null, menu = null } = {}, ticks = null) {
  const own = id ? drinkSections(ticks).get(id) : undefined
  return own ?? looksLikeDrinks(title, menu)
}

/**
 * What a sold dish's row (dish_cost_days: item_type, left_out, drink) counts
 * as: 'goods' (retail goods), 'drink', else 'food' (a line with no menu dish
 * too: an open item, GloriaFood's by name). null for a service: no cost %.
 */
export function saleKind(row) {
  if (!row || row.left_out === 'service' || row.item_type === 'service') return null
  if (row.item_type === 'goods') return 'goods'
  return row.drink ? 'drink' : 'food'
}

/**
 * How an item's usage is shared between food, drinks and retail goods, adding
 * up to 1: by what sales took of it ({ food, drink, goods }), else by what they
 * usually take (`usual`, an item nothing sold used lately), else all food.
 * Sales taken back (below zero) weigh by their size: drinks taken back are
 * still drinks.
 */
export function kindShares(kinds, usual = null) {
  for (const k of [kinds, usual]) {
    const parts = Object.keys(SALE_KINDS).map(key => [key, Math.abs(Number(k?.[key]) || 0)])
    const all = parts.reduce((t, [, v]) => t + v, 0)
    if (all > 0) return Object.fromEntries(parts.map(([key, v]) => [key, v / all]))
  }
  return { food: 1, drink: 0, goods: 0 }
}

/**
 * Add a usage's quantity to `into` ({ food, drink, goods }) by its own split:
 * kinds hold the quantity already, each with its sign, so part of a day (a day
 * split at a count) takes the same part of each. With no split kept: by
 * kindShares(), food.
 */
export function addKinds(into, qty, kinds) {
  const keys = Object.keys(SALE_KINDS)
  const own = keys.map(k => Number(kinds?.[k]) || 0)
  const all = own.reduce((t, v) => t + v, 0)
  const shares = kindShares(kinds)
  keys.forEach((k, i) => { into[k] = (into[k] || 0) + (Math.abs(all) > 1e-9 ? qty * own[i] / all : own.some(Boolean) ? own[i] : qty * shares[k]) })
  return into
}
