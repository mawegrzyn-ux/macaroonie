// shared/nav/scene.js: the live restaurant area's page in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). shared/nav/index.js gathers every area's file
// and describes the fields.

export const pages = [
  {
    path: '/live-restaurant', label: 'Live restaurant', icon: 'Store', module: 'pos_setup',
    section: 'Store tech', order: 15, catalogOrder: 185,
    keywords: 'live restaurant pixel art scene picture floor watch orders guests simulator',
    description: 'Your venue drawn as a picture, with its real menu screens and kitchen screens in it and a guest for each counter order.',
  },
]
