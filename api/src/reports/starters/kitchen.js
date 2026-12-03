// src/reports/starters/kitchen.js
//
// Starter reports on kitchen screens (docs/REPORTS.md 20, phase 3), by the
// Kitchen report's rules: a ticket is a bump that wasn't brought back, timed
// from reaching the station; on time and late by the station's own minutes.
// Dish times (migration 322): each dish at each station, from the rows
// shared/pos/kitchenTimes.js writes.

import { starter, m, share } from './define.js'

const TICKET_ROWS = ['bumped_at', 'venue.name', 'station_name', 'order_number', 'order_type', 'dishes', 'ticket_time', 'on_time', 'late']

/** Where these starters come in the list (index.js gathers this folder by it, then by file name). */
export const order = 90

export const starters = [
  starter({
    key: 'kitchen_ticket_times',
    name: 'Ticket times by station',
    about: 'Each kitchen station\'s tickets, how long they took on average and at the longest, and how many were on time or late by the station\'s own target and late minutes. Bumps brought back are left out.',
    period: 'last_week',
    spec: {
      subject: 'kitchen.tickets',
      rows: ['station_name'],
      values: m('tickets', 'dishes_total', 'average_time', 'longest', 'on_time_rate', 'late_count'),
      sort: [{ by: 'tickets', dir: 'desc' }],
      drill: { down: [{ field: 'bumped_at', bucket: 'hour' }, 'date', 'order_type', 'order_source'], rows: TICKET_ROWS },
      view: { kind: 'bar', x: 'station_name', y: ['average_time'], sideways: true },
    },
  }),

  starter({
    key: 'kitchen_dish_times',
    name: 'Dish times by station',
    about: 'How long each dish takes at each kitchen station: how many lines the station finished (3 x Fries on one line is one), the average, median and longest time from reaching the station to the station finishing it, the median of the dishes timed on their own (marked done on their own or bumped alone, not with a whole ticket), the share on time by the station\'s target minutes, and how many were finished elsewhere (the pass took them through, or the order was set ready from the office), which the times leave out. Dishes sit on the trading day they reached the station; a dish taken off the order after a station made it isn\'t counted.',
    period: 'last_week',
    spec: {
      subject: 'kitchen.dish_times',
      rows: ['station_name', 'dish'],
      values: m('lines', 'average_time', 'median_time', 'longest_time', 'own_median', 'on_time_rate', 'finished_elsewhere'),
      sort: [{ by: 'lines', dir: 'desc' }],
      drill: { down: ['how', { field: 'reached_at', bucket: 'hour' }, 'date', 'order_source'], rows: ['reached_at', 'venue.name', 'station_name', 'order_number', 'dish', 'time_at_station', 'how', 'held_by_sleeper', 'on_time'] },
    },
  }),

  starter({
    key: 'kitchen_times_by_hour',
    name: 'Ticket times by hour',
    about: 'The average ticket time at each station, hour by hour through the day: where the kitchen slows down.',
    period: 'last_week',
    spec: {
      subject: 'kitchen.tickets',
      kind: 'matrix',
      rows: [{ field: 'bumped_at', bucket: 'hour', label: 'Hour' }],
      columns: ['station_name'],
      values: m('average_time'),
      drill: { rows: TICKET_ROWS },
      view: { kind: 'heat' },
    },
  }),

  starter({
    key: 'kitchen_remakes',
    name: 'Remakes and why',
    about: 'Dishes the kitchen made again, by the reason given, with each reason\'s share of the remakes.',
    period: 'last_month',
    spec: {
      subject: 'kitchen.remakes',
      rows: ['reason'],
      values: [...m('remakes'), share('remakes', 'Share of remakes')],
      sort: [{ by: 'remakes', dir: 'desc' }],
      drill: { down: ['dish', 'station_name', { field: 'date', bucket: 'week' }], rows: ['remade_at', 'venue.name', 'station_name', 'dish', 'reason', 'order_number'] },
      view: { kind: 'bar', x: 'reason', y: ['remakes'], sideways: true },
    },
  }),

  starter({
    key: 'kitchen_screen_taps',
    name: 'Kitchen screens: taps by screen',
    about: 'What was done on each kitchen screen: dishes marked done and ticked off, tickets bumped and brought back, remakes, rushes and orders collected. Taps while no trading day was open aren\'t counted.',
    period: 'last_week',
    spec: {
      subject: 'kitchen.taps',
      rows: ['screen.name'],
      values: m('taps', 'dishes_done', 'dishes_ticked', 'bumps', 'recalls', 'remakes', 'rushes', 'collected'),
      sort: [{ by: 'taps', dir: 'desc' }],
      drill: { down: ['station.name', 'type', 'date'], rows: ['tapped_at', 'type', 'station.name', 'kitchen_order.number'] },
    },
  }),
]
