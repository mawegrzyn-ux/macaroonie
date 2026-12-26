// src/venueAccess/local-info.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/local-info/items',
    'POST /api/local-info/items',
    'DELETE /api/local-info/items/:id',
    'PATCH /api/local-info/items/:id',
    'PUT /api/local-info/items/:id/feedback',
    'POST /api/local-info/items/:id/separate',
    'POST /api/local-info/items/delete',
    'DELETE /api/local-info/sources/:id',
    'PATCH /api/local-info/sources/:id',
    'GET /api/local-info/venues/:venueId/sources',
    'POST /api/local-info/venues/:venueId/sources',
  ),
  // Not ready for a limited person: refused.
  ...later(
    'POST /api/local-info/sources/:id/learn',
    'DELETE /api/local-info/sources/:id/learned',
    'POST /api/local-info/sources/:id/run',
  ),
}
