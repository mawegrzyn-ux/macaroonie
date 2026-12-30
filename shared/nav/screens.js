// shared/nav/screens.js: the digital signage area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file and builds ROUTE_CATALOG, DEFAULT_NAV_TREE,
// NAV_KEYWORDS and NAV_DESCRIPTIONS from them; the fields are described there.

export const pages = [
  {
    path: '/screens', label: 'Digital signage', icon: 'Monitor', module: 'screens',
    section: 'Store tech', order: 90, catalogOrder: 680,
    keywords: 'menu screens digital signage displays tv boards order ready link pair code message notice poster window counter staff room',
    description: 'The screens on the walls at each venue: link one by its code, choose what it shows, and put a message on all of them.',
  },
  {
    path: '/screens/boards', label: 'Signage boards', icon: 'Presentation', module: 'screens',
    section: 'Store tech', order: 100, catalogOrder: 690,
    keywords: 'screen board designer menu boards digital signage design blocks order ready tiles video qr code offer event opening times hiring notice',
    description: 'Design what the screens show: menus, offers, events, opening times, notices and order numbers, from a starting point or your own.',
  },
  {
    path: '/screens/playlists', label: 'Signage playlists', icon: 'ListVideo', module: 'screens',
    section: 'Store tech', order: 110, catalogOrder: 700,
    keywords: 'screen playlists boards pictures videos rotation times of day transitions schedule',
    description: 'Boards, pictures and videos that take turns: how long each shows, the times of day and the transitions.',
  },
  {
    path: '/screens/walls', label: 'Signage walls', icon: 'Grid2x2', module: 'screens',
    section: 'Store tech', order: 120, catalogOrder: 710,
    keywords: 'screen walls video wall grid side by side',
    description: "Several screens side by side as one wall: the grid, each screen's place and what the wall shows.",
  },
]
