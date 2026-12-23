// shared/nav/shell.js: the Shell area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.

export const pages = [
  // Home: for everyone signed in (its tasks follow each person's own access,
  // migration 227 for the Today link it replaced), migration 273.
  {
    path: '/', label: 'Home', icon: 'Home',
    section: 'Home', order: 10, catalogOrder: 10,
    keywords: 'home start today ops tasks due now to do day plan checks morning front door pins shortcuts week ahead',
    description: 'Where the day starts: search or ask Pepper, your pins, what needs doing at a venue today and the week ahead.',
  },
  {
    path: '/settings', label: 'Settings', icon: 'SlidersHorizontal', module: 'settings',
    section: 'Admin', order: 30, catalogOrder: 830,
    accepts: ['tab'], tabs: ['business', 'look', 'fields', 'rules', 'devices', 'notices', 'device'],
    keywords: 'settings business company legal name privacy newsletter theme colour look appearance own custom fields rules automation shared device tablet pin notices notifications timeline status colours preferences',
    description: 'Your business details, the office\'s look, your own fields, rules, shared devices, your notices and how this device shows the Timeline.',
  },
  {
    path: '/nav-designer', label: 'Side menu', icon: 'Compass', module: 'nav_designer',
    section: 'Admin', order: 40, catalogOrder: 880,
    asks: ['navigation', 'navigation designer'],
    keywords: 'navigation menu designer sidebar links sections descriptions customise rearrange',
    description: 'Arrange this menu: sections, links, names, descriptions and who sees what.',
  },
  {
    path: '/docs', label: 'Developer notes', icon: 'BookMarked', module: 'documentation',
    section: 'Help', order: 20, catalogOrder: 920,
    asks: ['documentation'],
    keywords: 'documentation technical docs developer architecture reference',
    description: 'Technical notes on how the app is built, for developers.',
  },
  {
    path: '/help', label: 'Help', icon: 'HelpCircle', module: 'documentation',
    section: 'Help', order: 10, catalogOrder: 930,
    keywords: 'help guide how to user manual instructions',
    description: 'How to do things in the app, page by page.',
  },
]
