// shared/nav/work.js: the How we work area's page in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file; the fields are described there.

export const pages = [
  {
    path: '/how-we-work', label: 'How we work', icon: 'ListOrdered', module: 'recipes',
    section: 'Stock', order: 22, catalogOrder: 166,
    asks: ['process flow', 'process flows', 'steps of a recipe'],
    keywords: 'process processes steps step by step procedure sop standard operating manual how to make station stations time timing prep cook build pass hands on waiting photo picture print card kit tools',
    description: 'How each dish and batch is made, step by step: at which station, how long it takes, and what goes in. To read on the phone or print.',
    accepts: ['tab'], tabs: ['steps', 'stations', 'draft'],
  },
]
