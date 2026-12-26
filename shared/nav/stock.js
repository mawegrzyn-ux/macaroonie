// shared/nav/stock.js: the Stock area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.

export const pages = [
  {
    path: '/stock', label: 'Stock', icon: 'Boxes', module: 'stock',
    section: 'Stock', order: 25, catalogOrder: 166,
    asks: ['log a batch', 'food label', 'stock take', 'stocktake', 'count stock', 'waste'],
    keywords: 'stock stocktake stock take count counts counting approve count on hand stock level storage areas walk-in key items adjustment shrinkage ledger history waste wastage spoilage thrown away binned waste reasons transfer transfers send stock receive stock in transit lost in transit lost on the way usage usage from sales sales taken off theoretical usage sold recompute variance actual usage stock period close period food cost percent actual food cost theoretical food cost unexplained loss explain variance prep batch batches production made in house food label labels use by date allergen label central kitchen commissary production kitchen supply the venues what to make what to send',
    description: 'What you have at each venue: counts, prep batches and food labels, waste, transfers between venues, a central kitchen\'s list, and what is missing.',
    accepts: ['venue', 'tab'], tabs: ['on-hand', 'usage', 'variance', 'counts', 'kitchen', 'prep', 'waste', 'transfers', 'adjustments', 'settings'],
  },
]
