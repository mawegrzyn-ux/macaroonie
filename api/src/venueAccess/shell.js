// src/venueAccess/shell.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/business-details',
    'GET /api/nav/items',
    'GET /api/nav/route-catalog',
    'POST /api/notices/devices',
    'DELETE /api/notices/devices/:id',
    'GET /api/notices/settings',
    'PUT /api/notices/settings',
    'POST /api/notices/test',
    'GET /api/ops/sites',
    'GET /api/ops/skips',
    'POST /api/ops/tasks',
    'GET /api/ops/tasks/history',
    'GET /api/ops/tasks/people',
    'GET /api/ops/today',
    'GET /api/pins',
    'PUT /api/pins',
    'GET /api/reminders',
    'POST /api/reminders',
    'PATCH /api/reminders/:id',
    'DELETE /api/reminders/:id',
    'POST /api/reminders/:id/back',
    'POST /api/reminders/:id/done',
    'POST /api/reminders/:id/later',
    'POST /api/suggestions/hide',
    'GET /api/suggestions/team',
    'POST /api/usage/events',
    'GET /api/usage/recent',
  ),
  // Changes something every venue shares.
  ...group(
    'PUT /api/business-details',
    'POST /api/nav/items',
    'DELETE /api/nav/items/:id',
    'PATCH /api/nav/items/:id',
    'PATCH /api/nav/items/:id/reparent',
    'PATCH /api/nav/items/reorder',
    'POST /api/nav/reset',
    'PUT /api/office-look',
    'POST /api/suggestions/team',
    'DELETE /api/suggestions/team/:suggestionId',
  ),
}
