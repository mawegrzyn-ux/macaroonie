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
  '/how-we-work': '/mobile/how-we-work',
}

// A tab of an office page with a phone page of its own, or (null) none: the office opens it.
// Every tab of a page above is decided here (phonePath.test.mjs): one left out would
// open the page's phone page, which is something else.
const TABS = {
  '/stock': {
    counts: '/mobile/stock-count', waste: '/mobile/stock-waste', transfers: '/mobile/stock-transfers', kitchen: '/mobile/stock-kitchen',
    'on-hand': null, usage: null, variance: null, prep: null, adjustments: null, settings: null,
  },
  '/cash-recon': { week: '/mobile/cash-up', wages: '/mobile/wages' },
  '/orders': { board: '/mobile/orders', report: null, transactions: null },
  '/food-safety': { today: '/mobile/hs-dashboard', deliveries: null, holds: null, cooking: null },
  // The stations are read on the phone and written in the office, as the drafts are.
  '/how-we-work': { steps: '/mobile/how-we-work', stations: '/mobile/how-we-work', draft: null },
  '/purchasing': { order: '/mobile/purchasing', deliveries: '/mobile/purchasing', returns: '/mobile/purchasing' },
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
