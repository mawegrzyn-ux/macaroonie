// src/venueAccess/kiosk.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/pos/kiosk-analytics/sessions/:id',
    'GET /api/pos/kiosk-analytics/venues/:venueId',
    'GET /api/pos/kiosk-analytics/venues/:venueId/sessions',
  ),
  // Changes something every venue shares.
  ...group(
    'POST /api/ai/kiosk-designs/:id/words',
  ),
}
