// src/venueAccess/forecast.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'POST /api/ai/forecast/venues/:venueId/weeks/:weekStart/notes',
    'POST /api/ai/forecast/venues/:venueId/weeks/:weekStart/review',
    'GET /api/forecast/sales',
    'GET /api/forecast/venues/:venueId/accuracy',
    'POST /api/forecast/venues/:venueId/copy-settings',
    'DELETE /api/forecast/venues/:venueId/days/:day/mark',
    'PUT /api/forecast/venues/:venueId/days/:day/mark',
    'GET /api/forecast/venues/:venueId/parts',
    'PUT /api/forecast/venues/:venueId/parts',
    'GET /api/forecast/venues/:venueId/settings',
    'PUT /api/forecast/venues/:venueId/settings',
    'GET /api/forecast/venues/:venueId/weeks/:weekStart',
    'PUT /api/forecast/venues/:venueId/weeks/:weekStart',
    'POST /api/forecast/venues/:venueId/weeks/:weekStart/propose',
  ),
}
