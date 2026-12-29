// src/venueAccess/ordering.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/orders',
    'GET /api/orders/address-lookup',
    'GET /api/orders/:id',
    'POST /api/orders/:id/mark-paid',
    'POST /api/orders/:id/promised',
    'POST /api/orders/:id/refund',
    'POST /api/orders/:id/status',
    'GET /api/orders/availability/:venueId',
    'PUT /api/orders/availability/:venueId/:itemId',
    'POST /api/orders/gloriafood/:id/status',
    'POST /api/orders/hours/:venueId',
    'POST /api/orders/pause/:venueId',
    'GET /api/orders/report',
    'GET /api/orders/settings/:venueId',
    'PUT /api/orders/settings/:venueId',
    'GET /api/orders/transactions',
    'GET /api/orders/transactions.csv',
    'GET /api/promotions',
    'GET /api/promotions/catalog',
  ),
  // Changes something every venue shares.
  ...group(
    'DELETE /api/orders/address-lookup',
    'PUT /api/orders/address-lookup',
    'POST /api/promotions',
    'DELETE /api/promotions/:id',
    'PUT /api/promotions/:id',
    'PATCH /api/promotions/:id/active',
    'PATCH /api/promotions/reorder',
  ),
  // Not ready for a limited person: refused.
  ...later(
    'GET /api/orders/gateways',
    'GET /api/platform/stripe',
    'PUT /api/platform/stripe',
    'DELETE /api/stripe',
    'GET /api/stripe',
    'POST /api/stripe/connect',
    'DELETE /api/stripe/own',
    'PUT /api/stripe/own',
    'POST /api/stripe/refresh',
  ),
}
