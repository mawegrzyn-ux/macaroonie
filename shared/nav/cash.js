// shared/nav/cash.js: the Cash Recon area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.

export const pages = [
  {
    path: '/cash-recon', label: 'Cash-up', icon: 'Wallet', module: 'cash_recon',
    section: 'Money', order: 30, catalogOrder: 440,
    accepts: ['venue', 'date', 'week', 'tab'], tabs: ['week', 'wages'],
    asks: ['cash up', 'cashup', 'cashing up', 'end of day', 'card total', 'takings', 'close the till', 'wages', 'cash recon', 'cash reconciliation'],
    keywords: 'cash reconciliation cash up cashing up daily takings income variance expenses petty cash wages declare submit banking count',
    description: 'The daily cash-up: income, takings, expenses and wages for each day and week, with the variance.',
  },
  {
    path: '/cash-recon/receipts', label: 'Petty cash receipts', icon: 'Receipt', module: 'cash_recon',
    section: 'Money', order: 32, catalogOrder: 442,
    accepts: ['venue', 'week'],
    asks: ['petty cash', 'receipts', 'expense receipts', 'expenses'],
    keywords: 'petty cash expenses receipts photos pictures period week category total paid out vat missing receipt items',
    description: 'Every petty cash expense of a week, or any dates you pick, with its receipt, category and totals.',
  },
  {
    path: '/integrations', label: 'Sales imports', icon: 'Plug', module: 'cash_recon',
    section: 'Money', order: 35, catalogOrder: 445,
    asks: ['integrations', 'connect a till'],
    keywords: 'integrations loyverse square simphony other till pos connection sync sales import receipts webhook history api token',
    description: 'Other tills whose sales Macaroonie keeps: each connection, its venues, the last sync and the history import.',
  },
]
