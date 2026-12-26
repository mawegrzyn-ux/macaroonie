// src/venueAccess/loyalty.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // Not ready for a limited person: refused.
  ...later(
    'GET /api/loyalty/catalog',
    'GET /api/loyalty/members',
    'POST /api/loyalty/members',
    'GET /api/loyalty/members.csv',
    'GET /api/loyalty/members/:id',
    'PATCH /api/loyalty/members/:id',
    'POST /api/loyalty/members/:id/adjust',
    'POST /api/loyalty/members/:id/erase',
    'GET /api/loyalty/members/:id/export',
    'POST /api/loyalty/members/:id/join-loyalty',
    'POST /api/loyalty/members/:id/new-card',
    'POST /api/loyalty/members/:id/redemptions/:rid/release',
    'POST /api/loyalty/members/:id/rewards',
    'DELETE /api/loyalty/members/:id/rewards/:rid',
    'GET /api/loyalty/platform/wallet',
    'DELETE /api/loyalty/platform/wallet/:kind',
    'PUT /api/loyalty/platform/wallet/:kind',
    'GET /api/loyalty/programme',
    'PUT /api/loyalty/programme',
    'POST /api/loyalty/rewards',
    'DELETE /api/loyalty/rewards/:id',
    'PUT /api/loyalty/rewards/:id',
    'PATCH /api/loyalty/rewards/reorder',
    'POST /api/loyalty/stamp-cards',
    'DELETE /api/loyalty/stamp-cards/:id',
    'PUT /api/loyalty/stamp-cards/:id',
    'GET /api/loyalty/teaser',
    'GET /api/loyalty/wallet',
    'PUT /api/loyalty/wallet/:kind',
  ),
}
