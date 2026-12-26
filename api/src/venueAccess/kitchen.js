// src/venueAccess/kitchen.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/pos/kds-designs',
    'GET /api/pos/venues/:venueId/prep-times',
    'PUT /api/pos/venues/:venueId/prep-times',
    'POST /api/pos/venues/:venueId/prep-times/learn',
  ),
  // Changes something every venue shares.
  ...group(
    'POST /api/pos/kds-designs',
    'DELETE /api/pos/kds-designs/:id',
    'PUT /api/pos/kds-designs/:id',
    'PUT /api/pos/kds-designs/:id/default',
  ),
}
