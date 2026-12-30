// shared/nav/display.js: the Customer displays area's pages in the admin's menu
// (docs/PARALLEL_WORK.md 3.6). One record per page: shared/nav/index.js
// gathers every area's file; the fields are described there.

export const pages = [
  {
    path: '/pos/displays', label: 'Customer displays', icon: 'MonitorCheck', module: 'pos_setup',
    section: 'Store tech', order: 62, catalogOrder: 232,
    asks: ['customer display', 'customer displays'],
    keywords: 'customer facing display second screen guest screen till kiosk link pair code email signature',
    description: 'Screens that face the guest: link one by its code, and choose the till or kiosk whose order it shows.',
  },
  {
    path: '/pos/display-designs', label: 'Customer display designer', icon: 'PanelTop', module: 'pos_setup',
    section: 'Store tech', order: 64, catalogOrder: 234,
    keywords: 'customer facing display designer size proportion orientation layout pages welcome order paying thank you pictures email question signature',
    description: 'Design what customer displays show: their size and shape, and what is on the screen before, during and after an order.',
  },
]
