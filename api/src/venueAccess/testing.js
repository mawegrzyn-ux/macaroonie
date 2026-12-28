// src/venueAccess/testing.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // Not ready for a limited person: refused.
  ...later(
    'DELETE /api/platform/testing/github-key',
    'GET /api/platform/testing/estimates',
    'GET /api/platform/testing/github-key',
    'PUT /api/platform/testing/github-key',
    'GET /api/platform/testing/manual',
    'POST /api/platform/testing/manual/:check/runs',
    'DELETE /api/platform/testing/manual/runs/:id',
    'PATCH /api/platform/testing/manual/runs/:id',
    'GET /api/platform/testing/manual/runs/:id/evidence/:file',
    'GET /api/platform/testing/runs',
    'GET /api/platform/testing/runs/:id',
    'GET /api/platform/testing/runs/:id/log',
    'GET /api/platform/testing/scheduled-tests',
    'GET /api/platform/testing/tests',
    'GET /api/platform/testing/tests/:suite',
    'GET /api/platform/testing/tests/:suite/file',
    'GET /api/platform/testing/tests/search',
    'GET /api/platform/testing/tools',
    'GET /api/platform/testing/trends',
  ),
}
