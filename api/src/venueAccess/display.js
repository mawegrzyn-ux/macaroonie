// src/venueAccess/display.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/customer-displays/designs',
    'GET /api/customer-displays/designs/:id',
    'GET /api/customer-displays/checks/:checkId/entries',
    'DELETE /api/customer-displays/entries/:id',
  ),
  // Changes something every venue shares.
  ...group(
    'POST /api/customer-displays/designs',
    'PUT /api/customer-displays/designs/:id',
    'DELETE /api/customer-displays/designs/:id',
  ),
}
