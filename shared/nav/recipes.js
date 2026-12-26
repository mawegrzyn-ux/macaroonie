// shared/nav/recipes.js: the Recipes area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.

export const pages = [
  {
    path: '/recipes', label: 'Recipes', icon: 'ChefHat', module: 'recipes',
    section: 'Stock', order: 20, catalogOrder: 165,
    keywords: 'recipes recipe book prep batch sub-recipe ingredients method photo dish cost plate cost food cost costing portion yield gp margin allergen allergens allergen check may contain declared allergens recipe pack packs franchise franchisor franchisee share recipes',
    description: 'What goes into each dish and each batch you make, how to make it, and what it costs.',
    // fix: What to fix, which the page keeps as ?fix=1.
    accepts: ['tab'], tabs: ['recipes', 'fix', 'dishes', 'options', 'allergens', 'packs'],
  },
  {
    path: '/menu-margins', label: 'Menu margins', icon: 'BadgePercent', module: 'costing',
    section: 'Stock', order: 30, catalogOrder: 167,
    keywords: 'menu margins margin gp gross profit cost percent cost percentage food cost plate cost dish cost target threshold vat net price meal deal options sold dishes sold theoretical cost theoretical food cost menu engineering stars dogs plough horse puzzle scenario what if price change push prices price creep cost creep price rise cost alert',
    description: 'What each dish costs you and earns you, which ones cost too much, and what a new price would do.',
    accepts: ['tab'], tabs: ['margins', 'sold', 'engineering', 'scenarios'],
  },
]
