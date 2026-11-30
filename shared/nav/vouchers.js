// shared/nav/vouchers.js: the Vouchers area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.
// Migration 327 put the link into existing menus, straight after Loyalty.

export const pages = [
  {
    path: '/vouchers', label: 'Gift vouchers', icon: 'Ticket', module: 'vouchers',
    section: 'Service', order: 45, catalogOrder: 95,
    accepts: ['tab'], tabs: ['designs', 'settings'],
    keywords: 'gift vouchers gift cards voucher designs money vouchers item vouchers experience gift balance expiry',
    description: 'Gift vouchers: what you sell as money or item vouchers, where they are sold and spent, how long they last, and the vouchers settings.',
  },
]
