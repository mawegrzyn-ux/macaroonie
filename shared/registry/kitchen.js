// shared/registry/kitchen.js: the Kitchen area's business objects
// (shared/registry/index.js says what a record holds).

export const objects = [
  {
    key: 'kitchen.tickets', label: 'Kitchen ticket', plural: 'Kitchen tickets', words: ['ticket', 'kds', 'remake', 'ticket time'],
    table: 'kds_log', subjects: ['kitchen.tickets', 'kitchen.remakes', 'kitchen.orders', 'kitchen.taps', 'kitchen.dish_times'],
    page: '/pos/kitchen',
  },
  {
    key: 'kitchen.stations', label: 'Kitchen station', plural: 'Kitchen stations', words: ['station', 'kitchen screen'],
    table: 'kds_stations', subjects: ['kitchen.stations'],
    page: '/pos/kitchen',
    actions: ['switch_station'],
  },
  {
    key: 'kitchen.flows', label: 'Kitchen flow', plural: 'Kitchen flows', words: ['flow', 'kitchen route', 'where dishes go'],
    table: 'kds_flows',
    page: '/pos/kitchen-flow',
    actions: ['switch_kitchen_flow', 'make_kitchen_flow', 'change_kitchen_flow', 'delete_kitchen_flow'],
  },
]
