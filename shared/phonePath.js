// shared/phonePath.js: the phone app's own page for an office address.
//
// The phone (/mobile, ops.<domain>) has its own page for the everyday ones.
// phonePath() gives it, with the address's ?query (a venue, a day, one order)
// kept: the phone page reads it as the office page does (useDeepLink()). null
// when the phone has none, and the office opens it. Used by opsLink()
// (admin/src/mobile/today.js: Today's tasks, Pepper's cards and the links in
// its answers) and by ToPhonePage in admin/src/main.jsx (an office address
// opened on the phone's host).

const PAGES = {
  '/purchasing': '/mobile/purchasing',
  '/cash-recon': '/mobile/cash-up',
  '/cash-recon/receipts': '/mobile/expenses/receipts',
  '/orders': '/mobile/orders',
  '/timeline': '/mobile/timeline',
  '/bookings': '/mobile/guest-list',
  '/rota': '/mobile/rota',
  '/allergens': '/mobile/allergens',
  '/reports': '/mobile/reports',
  '/food-safety': '/mobile/hs-dashboard',
  '/checklists': '/mobile/hs-dashboard',
  '/hs-dashboard': '/mobile/hs-dashboard',
  // Stock counts happen in the walk-in: the phone's count page reads ?venue= and ?count= (Today's stock cards).
  '/stock': '/mobile/stock-count',
}

// A tab of an office page with a phone page of its own, or (null) none: the office opens it.
// Variance is reviewed on the Stock page (phase 6a).
const TABS = {
  '/stock': { waste: '/mobile/stock-waste', transfers: '/mobile/stock-transfers', kitchen: '/mobile/stock-kitchen', variance: null },
  '/cash-recon': { wages: '/mobile/wages' },
}

// One report: a saved one's id, or a ready-made one's key. Not Past runs, Schedules or the builder.
const ONE_REPORT = /^\/reports\/([0-9a-f]{8}-[0-9a-f-]{27}|starter(:|%3A)[a-z0-9_]+)$/i

/** '/rota?venue=..&week=..' -> '/mobile/rota?venue=..&week=..'; null when the phone has no page for it. */
export function phonePath(path) {
  const [, base, query = ''] = /^([^?#]*)(\?[^#]*)?/.exec(String(path || '/'))
  if (/^\/mobile(\/|$)/.test(base)) return String(path)
  const tab = new URLSearchParams(query).get('tab')
  const tabs = TABS[base]
  if (tabs && tab && tab in tabs) return tabs[tab] && tabs[tab] + query
  if (PAGES[base]) return PAGES[base] + query
  return ONE_REPORT.test(base) ? '/mobile' + base + query : null
}
