// shared/nav/vouchers.js: the Vouchers area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.
// Migration 327 put the link into existing menus, straight after Loyalty.
// The keyword vouchers was Promotions' (shared/nav/ordering.js) until step W2.

export const pages = [
  {
    path: '/vouchers', label: 'Gift vouchers', icon: 'Ticket', module: 'vouchers',
    section: 'Service', order: 45, catalogOrder: 95,
    accepts: ['tab'], tabs: ['vouchers', 'sales', 'designs', 'batches', 'settings'],
    keywords: 'vouchers gift vouchers gift cards voucher designs money vouchers item vouchers experience gift balance expiry outstanding issue voucher extend adjust cancel freeze sell vouchers online voucher shop website sales printed cards',
    description: 'Gift vouchers: every voucher sold, what is still to be spent, selling them from the office and putting one right (extend, adjust, hold, cancel, a new code); what you sell as money or item vouchers, and the vouchers settings.',
  },
]
