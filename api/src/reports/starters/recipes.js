// src/reports/starters/recipes.js
//
// Starter reports on recipes (inventory phase 1): which recipes can't be
// costed in full yet, and what each recipe costs at each venue. Both read
// Recipe costs (Costing view), worked out at today's standard supplier
// prices: they have no period, and the venues choice narrows the venues.
// Phase 2: dishes over the target cost % and dishes with no recipe, from
// Dish margins (Costing view), today's prices too. Phase 3: uncosted dishes
// by sales, from Recipe coverage (sales in pounds need till reports view).
// Phase 7a: menu engineering this month, from Menu engineering. Phase 7b:
// dishes that crossed the cost limit after a price change, from Cost alerts.
// Phase 8a: dishes with allergen differences (Allergen checks) and items with
// unknown allergens (since inventory.allergen-reports: the check's own gaps at
// each venue, Allergens unknown by venue; with Allergen checks by venue). Phase 8b: dishes whose
// calories differ (Calorie checks) and items with no energy figure (Inventory
// items' energy fields).

import { starter } from './define.js'

/** Where these starters come in the list (index.js gathers this folder by it, then by file name). */
export const order = 65

export const starters = [
  starter({
    key: 'recipes_not_fully_costed',
    name: 'Recipes not fully costed',
    about: 'Recipes in use that can\'t be costed in full at a venue: partly costed (some lines have no supplier price or no size for their unit) or not costed at all, with how many gaps each has. Open one to see each gap and how to fix it.',
    period: false,
    spec: {
      subject: 'recipes.costs',
      kind: 'list',
      rows: ['name', 'kind', 'venue.name', 'coverage', 'gaps', 'costed_lines', 'lines'],
      filters: [{ field: 'coverage', op: 'is_not', value: 'full' }, { field: 'active', op: 'is', value: true }],
      sort: [{ by: 'gaps', dir: 'desc' }, { by: 'name', dir: 'asc' }],
    },
  }),

  // Phase 2: dish margins (Costing view), today's prices.
  starter({
    key: 'dishes_over_target',
    name: 'Dishes over the target cost %',
    about: 'Dishes on your live menus whose cost % is above the target at a venue and order type (over target, or over the limit), dearest first: the menu price, the price net of VAT, what the dish costs there, its gross profit and cost %. A meal deal is judged at its highest cost %: the picks that cost most for what they sell for, extra charges included.',
    period: false,
    spec: {
      subject: 'recipes.margins',
      kind: 'list',
      rows: ['dish', 'menu', 'venue.name', 'order_type', 'price', 'net', 'cost', 'gp', 'cost_pct', 'target_pct', 'band'],
      filters: [{ field: 'band', op: 'in', value: ['watch', 'over'] }],
      sort: [{ by: 'cost_pct', dir: 'desc' }, { by: 'dish', dir: 'asc' }],
    },
  }),

  starter({
    key: 'dishes_no_recipe',
    name: 'Dishes with no recipe',
    about: 'Dishes on your live menus with no recipe linked at a venue and order type, so they have no cost and no margin there. Link each on the Recipes page, Dishes tab (it offers matches by product code and name). Meal deals and services need no recipe and are left out.',
    period: false,
    spec: {
      subject: 'recipes.margins',
      kind: 'list',
      rows: ['dish', 'menu', 'section', 'venue.name', 'order_type', 'price'],
      filters: [{ field: 'has_recipe', op: 'is', value: false }, { field: 'kind', op: 'in', value: ['dish', 'goods'] }],
      sort: [{ by: 'dish', dir: 'asc' }],
    },
  }),

  // Phase 3: what was sold and can't be costed, from Recipe coverage.
  starter({
    key: 'uncosted_dishes_by_sales',
    name: 'Uncosted dishes by sales',
    about: 'The dishes sold in the last 14 days that couldn\'t be costed as they were sold (with the options and meal deal picks each sale had), most units first: how many sold and how many weren\'t costed, what they sold for net, and why not (no recipe linked, a recipe with gaps, an option with no rule or not matched, an item with no price) with how to fix it. From usage from sales (inventory phase 5). Costing these first costs most of what you sell.',
    period: { relative: 'last_n_days', n: 14 },
    spec: {
      subject: 'stock.dish_sales',
      rows: ['dish', 'venue.name', 'why', 'fix'],
      values: [{ measure: 'uncosted' }, { measure: 'units_sold' }, { measure: 'net_sales' }],
      // Units not costed, not "not fully costed": open items, services and dishes gone from every menu are left
      // out (left_out, with no units uncosted), never listed as dishes to cost.
      filters: [{ field: 'uncosted_units', op: 'gt', value: 0 }],
      sort: [{ by: 'uncosted', dir: 'desc' }],
    },
  }),

  // Phase 7a: menu engineering from what sold this month (GP and classes need till reports view too).
  starter({
    key: 'menu_engineering_month',
    name: 'Menu engineering this month',
    about: 'Each dish sold this month in each menu section as a star (sells well and earns at least the section\'s average gross profit per unit), plough-horse (sells well, earns less), puzzle (earns more, sells little) or dog (neither), at each venue, with its units, share of the section, GP per unit, total GP, cost % and what to do with it; a dish on the menu with no sales is listed as such. From usage from sales; a meal deal is one dish of its own section.',
    period: { relative: 'this_month' },
    // inventory.engineering-more: each venue engineered on its own (the subject has a venue since wave 5).
    spec: {
      subject: 'recipes.engineering',
      kind: 'list',
      rows: ['venue.name', 'section', 'dish', 'class', 'units', 'share', 'gp_per_unit', 'section_gp_per_unit', 'gp', 'cost_pct', 'suggestion'],
      sort: [{ by: 'venue.name', dir: 'asc' }, { by: 'section', dir: 'asc' }, { by: 'units', dir: 'desc' }],
    },
  }),

  starter({
    key: 'recipes_cost_by_venue',
    name: 'Recipe cost by venue',
    about: 'What each recipe in use costs at each venue at today\'s standard supplier prices, before VAT: per portion for a dish, per unit for a prep recipe, and how much of it could be costed. A partly costed recipe\'s cost leaves its gaps out.',
    period: false,
    spec: {
      subject: 'recipes.costs',
      kind: 'list',
      rows: ['name', 'kind', 'venue.name', 'unit_cost', 'unit', 'cost', 'coverage'],
      filters: [{ field: 'active', op: 'is', value: true }],
      sort: [{ by: 'name', dir: 'asc' }],
    },
  }),

  // Phase 7b: price creep, from Cost alerts (Costing view).
  starter({
    key: 'dishes_crossed_cost_limit',
    name: 'Dishes that crossed the cost limit',
    about: 'The dishes a supplier price change took over their cost target or limit this month so far (today\'s too), newest first: the venue, the cost % before and after (at today\'s menu price, at the order type where it is worst), the % it crossed, what moved (the ingredients whose cost went up), where the change came from, and whether someone has marked it seen on the Menu margins page.',
    period: { relative: 'month_to_date' },
    spec: {
      subject: 'recipes.cost_alerts',
      kind: 'list',
      rows: ['date', 'dish', 'venue.name', 'order_type', 'old_cost_pct', 'new_cost_pct', 'crossed_pct', 'cause', 'source', 'seen_by'],
      sort: [{ by: 'date', dir: 'desc' }, { by: 'new_cost_pct', dir: 'desc' }],
    },
  }),

  // Phase 8a (migration 316): the allergen check, from Allergen checks (Recipes view).
  starter({
    key: 'dishes_with_allergen_differences',
    name: 'Dishes with allergen differences',
    about: 'Dishes whose declared allergens differ from what their recipes suggest and that nobody has decided yet, as last worked out on the Recipes page\'s Allergens tab: what differs in words ("the recipe has sesame; the dish does not say so") and how many ingredients\' allergens are still unknown. Open one to see the evidence and accept or dismiss each. The declaration is what guests are told: a person decides.',
    period: false,
    venues: false,
    spec: {
      subject: 'recipes.allergen_checks',
      kind: 'list',
      rows: ['dish', 'menu', 'section', 'what_differs', 'differences', 'gaps', 'worked_at'],
      filters: [{ field: 'status', op: 'is', value: 'open' }],
      sort: [{ by: 'differences', dir: 'desc' }, { by: 'dish', dir: 'asc' }],
    },
  }),
  // inventory.allergen-reports (23 Dec 2026): the gaps in the allergen check, from the check's own
  // gaps at each venue (Allergens unknown by venue, Recipes view), no longer from Supplier prices.
  starter({
    key: 'items_with_unknown_allergens',
    name: 'Items with unknown allergens',
    about: 'What the allergen check can\'t know at each venue, by ingredient: a supplier product whose allergens nobody has put in, an item with no supplier product, a substitute delivered, and the dishes each holds up. Worked out now by the Recipes page\'s own rule, at the products each venue orders. Put them in on the Items and prices page from the product\'s spec sheet, or have Pepper read the sheet.',
    period: false,
    spec: {
      subject: 'recipes.allergen_gaps',
      kind: 'list',
      rows: ['item', 'venue.name', 'supplier', 'product', 'dish', 'reason', 'fix'],
      filters: [{ field: 'reason', op: 'in', value: ['unknown', 'no_product', 'substitute'] }],
      sort: [{ by: 'item', dir: 'asc' }],
    },
  }),
  // The allergen check at each venue (Allergen checks by venue, Recipes view).
  starter({
    key: 'allergen_checks_by_venue',
    name: 'Allergen checks by venue',
    about: 'Each dish and meal deal at each venue whose declared allergens differ from what that venue\'s recipes and supplier products suggest, or that can\'t be confirmed yet because something isn\'t known, worked out now. Open one to see the evidence and accept or dismiss it on the Recipes page. The declaration is what guests are told: a person decides.',
    period: false,
    spec: {
      subject: 'recipes.allergen_venues',
      kind: 'list',
      rows: ['dish', 'venue.name', 'menu', 'state', 'what_differs', 'unknown'],
      filters: [{ field: 'state', op: 'in', value: ['open', 'incomplete'] }],
      sort: [{ by: 'differences', dir: 'desc' }, { by: 'dish', dir: 'asc' }],
    },
  }),

  // Phase 8b (migration 318): the calorie check, from Calorie checks (Recipes view).
  starter({
    key: 'dishes_with_calorie_differences',
    name: 'Dishes with calorie differences',
    about: 'Dishes whose declared calories differ from what one serving of their recipe comes to (beyond 10%), or that declare none, and nobody has decided yet, as last worked out on the Recipes page\'s Allergens tab. Open one to see what gives the most and accept or dismiss it. Calorie labelling applies in England to businesses with 250 or more employees, counting a franchise\'s whole network: confirm the detail before relying on it.',
    period: false,
    venues: false,
    spec: {
      subject: 'recipes.calorie_checks',
      kind: 'list',
      rows: ['dish', 'menu', 'section', 'difference', 'suggested_kcal', 'declared_kcal', 'worked_at'],
      filters: [{ field: 'status', op: 'is', value: 'open' }],
      sort: [{ by: 'dish', dir: 'asc' }],
    },
  }),
  // From Inventory items (Supplier orders setup view): the gaps in the calorie check.
  starter({
    key: 'items_with_no_energy',
    name: 'Items with no energy figure',
    about: 'Stock items in use, in a recipe, with no energy (kcal per 100 g, per 100 ml, or each). A dish using one has no suggested calories until it is put in, from the item\'s label, its spec sheet or a food table, on the Items and prices page.',
    period: false,
    venues: false,
    spec: {
      subject: 'purchasing.items',
      kind: 'list',
      rows: ['name', 'category.name', 'base_unit', 'energy_known'],
      filters: [{ field: 'energy_known', op: 'is', value: false }, { field: 'in_recipes', op: 'is', value: true }, { field: 'active', op: 'is', value: true }],
      sort: [{ by: 'name', dir: 'asc' }],
    },
  }),
]
