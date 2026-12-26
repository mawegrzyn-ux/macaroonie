// src/venueAccess/hub.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // Not ready for a limited person: refused.
  ...later(
    'DELETE /api/platform/android-app',
    'GET /api/platform/android-app',
    'PUT /api/platform/android-app',
  ),
}
