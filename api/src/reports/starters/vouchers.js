// src/reports/starters/vouchers.js
//
// Starter reports on gift vouchers (gift vouchers step P1; docs/VOUCHERS.md
// 11). Vouchers sold on the website or from the office belong to no venue
// (Head office, D12): the starters that ask for venues say a venue picked
// leaves them out.

import { starter, m } from './define.js'

/** Where these starters come in the list (index.js gathers this folder by it, then by file name). */
export const order = 85

export const starters = [
  starter({
    key: 'vouchers_outstanding',
    name: 'Outstanding vouchers',
    about: 'What the group owes on gift vouchers as at the end of the period (now, for today): by design, with the VAT already paid at sale on item vouchers and the value less it. A venue picked shows the vouchers it sold; the website\'s and the office\'s show only with every venue.',
    period: 'today',
    spec: {
      subject: 'vouchers.balances',
      rows: ['design.name'],
      values: m('vouchers', 'liability', 'spv_vat_total', 'net_liability'),
      sort: [{ by: 'liability', dir: 'desc' }],
      drill: { down: ['kind', 'sold_channel', 'sold_place'], rows: ['voucher.voucher_no', 'design.name', 'kind', 'sold_place', 'gross', 'spv_vat', 'net'] },
    },
  }),

  starter({
    key: 'vouchers_sold_redeemed_by_venue',
    name: 'Vouchers sold and redeemed by venue',
    about: 'Each venue\'s gift voucher sales and redemptions (less what was given back): sold on the till at the venue, redeemed at its till, kiosk or online. The website, the office and expiry belong to no venue, so they show only with every venue.',
    period: 'last_month',
    spec: {
      subject: 'vouchers.history',
      rows: ['venue.name'],
      values: m('sold_count', 'sold', 'redemptions', 'redeemed'),
      sort: [{ by: 'sold', dir: 'desc' }],
      drill: { down: ['channel', { field: 'date', bucket: 'week' }], rows: ['at', 'voucher.voucher_no', 'kind', 'amount', 'venue.name', 'channel'] },
    },
  }),

  starter({
    key: 'vouchers_cross_venue',
    name: 'Cross-venue voucher settlement',
    about: 'Gift vouchers redeemed at each venue (less what was given back), by where they were sold: the venue itself, another venue, or Head office (the website and the office). What one venue took on vouchers another sold is what they settle between them.',
    period: 'last_month',
    spec: {
      subject: 'vouchers.history',
      rows: ['venue.name'],
      columns: ['voucher.sold_place'],
      values: m('redeemed'),
      filters: [{ field: 'kind', op: 'in', value: ['redeem', 'credit'] }],
      sort: [{ by: 'venue.name', dir: 'asc' }],
    },
  }),

  starter({
    key: 'vouchers_expiring',
    name: 'Vouchers expiring in the next 30 days',
    about: 'Gift vouchers active or on hold with value left that expire in the next 30 days, soonest first, with what is left on each: whenever they were sold.',
    // Whenever they were sold: what counts is when they expire.
    period: false,
    spec: {
      subject: 'vouchers.vouchers',
      kind: 'list',
      rows: ['expires_on', 'voucher_no', 'design.name', 'kind', 'status', 'balance', 'sold_place', 'has_account'],
      filters: [{ field: 'expiring_soon', op: 'is', value: true }],
      sort: [{ by: 'expires_on', dir: 'asc' }],
    },
  }),

  starter({
    key: 'vouchers_expired_by_month',
    name: 'Expired voucher value by month',
    about: 'Value left on gift vouchers when they expired, month by month (breakage), and beside it what was put back when an expired voucher was extended. Expiry belongs to no venue: it shows with every venue picked.',
    period: { relative: 'last_n_days', n: 365 },
    spec: {
      subject: 'vouchers.history',
      rows: [{ field: 'date', bucket: 'month' }],
      values: m('expired', 'put_back'),
      filters: [{ field: 'kind', op: 'in', value: ['expire', 'reinstate'] }],
      sort: [{ by: 'date:month', dir: 'asc' }],
      drill: { down: ['voucher.design.name'], rows: ['at', 'voucher.voucher_no', 'voucher.design.name', 'kind', 'amount'] },
      view: { kind: 'bar', x: 'date:month', y: ['expired'] },
    },
  }),

  starter({
    key: 'vouchers_website_sales',
    name: 'Website voucher sales',
    about: 'Gift vouchers bought on the website, week by week, on the day they were paid: purchases, takings, refunds and takings less refunds. They belong to no venue.',
    period: { relative: 'last_n_days', n: 84 },
    venues: false,
    spec: {
      subject: 'vouchers.sales',
      rows: [{ field: 'date', bucket: 'week' }],
      values: m('purchases', 'takings', 'refunds', 'net_takings'),
      filters: [{ field: 'channel', op: 'is', value: 'web' }],
      sort: [{ by: 'date:week', dir: 'asc' }],
      drill: { down: ['status'], rows: ['paid_at', 'status', 'total', 'refunded'] },
      view: { kind: 'bar', x: 'date:week', y: ['takings'] },
    },
  }),

  starter({
    key: 'vouchers_item_redeemed',
    name: 'Item vouchers redeemed',
    about: 'Item gift vouchers (a dish or a set of them) spent, by design: how many times and their value. Value given back comes off the value, not the count; open a design to see each venue.',
    period: 'last_month',
    spec: {
      subject: 'vouchers.history',
      rows: ['voucher.design.name'],
      values: m('redemptions', 'redeemed'),
      filters: [{ field: 'kind', op: 'in', value: ['redeem', 'credit'] }, { field: 'voucher.kind', op: 'is', value: 'item' }],
      sort: [{ by: 'redemptions', dir: 'desc' }],
      drill: { down: ['venue.name', { field: 'date', bucket: 'week' }], rows: ['at', 'voucher.voucher_no', 'voucher.design.name', 'kind', 'venue.name', 'channel'] },
    },
  }),
]
