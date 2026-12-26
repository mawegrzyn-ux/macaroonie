// src/venueAccess/reports.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'POST /api/ai/reports/build',
    'GET /api/reports',
    'POST /api/reports',
    'DELETE /api/reports/:id',
    'GET /api/reports/:id',
    'PUT /api/reports/:id',
    'POST /api/reports/:id/blocks/:blockId/run',
    'POST /api/reports/:id/copy',
    'POST /api/reports/:id/export',
    'POST /api/reports/:id/files',
    'POST /api/reports/:id/print-link',
    'POST /api/reports/:id/run',
    'GET /api/reports/:id/schedules',
    'POST /api/reports/:id/schedules',
    'POST /api/reports/:id/send',
    'DELETE /api/reports/:id/star',
    'POST /api/reports/:id/star',
    'GET /api/reports/alerts',
    'GET /api/reports/catalogue',
    'POST /api/reports/export',
    'DELETE /api/reports/files/:fileId',
    'GET /api/reports/files/:fileId',
    'GET /api/reports/layouts',
    'POST /api/reports/plan',
    'POST /api/reports/preview',
    'GET /api/reports/recipients',
    'GET /api/reports/runs',
    'GET /api/reports/schedules',
    'DELETE /api/reports/schedules/:scheduleId',
    'GET /api/reports/schedules/:scheduleId',
    'PATCH /api/reports/schedules/:scheduleId',
    'POST /api/reports/schedules/:scheduleId/pause',
    'POST /api/reports/schedules/:scheduleId/resume',
    'POST /api/reports/schedules/:scheduleId/send',
  ),
  // Changes something every venue shares.
  ...group(
    'PUT /api/reports/:id/layout',
    'PATCH /api/reports/:id/sharing',
    'POST /api/reports/layouts',
    'DELETE /api/reports/layouts/:layoutId',
    'PUT /api/reports/layouts/:layoutId',
  ),
  // Not ready for a limited person: refused.
  ...later(
    'POST /api/reports/:id/data-links',
    'GET /api/reports/data-links',
    'DELETE /api/reports/data-links/:linkId',
    'PATCH /api/reports/data-links/:linkId',
    'POST /api/reports/data-links/:linkId/new-key',
  ),
}
