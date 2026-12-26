// src/venueAccess/emails.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/email-templates/context',
    'GET /api/email-templates/log',
  ),
  // Changes something every venue shares.
  ...group(
    'POST /api/ai/email-templates/words',
    'PUT /api/email-templates/designs',
    'DELETE /api/email-templates/designs/:designId',
    'DELETE /api/email-templates/look',
    'PUT /api/email-templates/look',
    'POST /api/email-templates/preview',
  ),
  // Not ready for a limited person: refused.
  ...later(
    'GET /api/email-monitoring/log',
    'GET /api/email-monitoring/stats',
    'GET /api/email-monitoring/summary',
    'GET /api/email-monitoring/suppressions/:type',
    'DELETE /api/email-monitoring/suppressions/:type/:email',
    'POST /api/email-templates/send-test',
    'GET /api/email-templates/settings/:venueId',
    'PATCH /api/email-templates/settings/:venueId',
    'POST /api/email-templates/settings/:venueId',
    'POST /api/email-templates/test',
  ),
}
