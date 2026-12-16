// shared/nav/forecast.js: the forecast area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6; docs/FORECAST.md 8.2). One record per page:
// shared/nav/index.js gathers every area's file and builds ROUTE_CATALOG,
// DEFAULT_NAV_TREE, NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields
// are described there. Existing menus got the link from migration 352.

export const pages = [
  {
    path: '/forecast', label: 'Sales forecast', menuLabel: 'Forecast', icon: 'TrendingUp', module: 'forecast',
    section: 'Money', order: 15, catalogOrder: 425, accepts: ['venue', 'week'],
    keywords: 'forecast sales forecast budget target projection expected takings predict plan week day part last year accuracy pepper proposal',
    description: 'Each venue\'s sales forecast by week: Pepper\'s proposal, your own figures, last year and actual sales side by side, with how accurate each was.',
  },
]
