// src/venueAccess/texts.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/texts/account',
    'GET /api/texts/log',
    'GET /api/texts/stops',
    'GET /api/texts/venues/:venueId',
    'PUT /api/texts/venues/:venueId',
  ),
  // The account, its money and the numbers that get none are every venue's.
  ...group(
    'PUT /api/texts/account',
    'PATCH /api/texts/account',
    'DELETE /api/texts/account',
    'POST /api/texts/test',
    'POST /api/texts/stops',
    'DELETE /api/texts/stops/:stopId',
  ),
}
