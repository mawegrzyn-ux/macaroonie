// src/venueAccess/scene.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // Reads the picture it is sent and nothing of a venue's.
  ...open('POST /api/ai/scene/finish', 'POST /api/ai/scene/thing', 'POST /api/ai/scene/thing/look', 'POST /api/ai/scene/plan'),
  // The group's own list of things to put on a plan is every venue's: read by everybody, changed by whoever has them all.
  ...open('GET /api/scene/things'),
  // A 3D model of the group's, fetched by whoever sees a plan with it, added for the plan they are drawing.
  ...open('GET /api/scene/models/:modelId', 'POST /api/scene/models'),
  ...group('POST /api/scene/things', 'PATCH /api/scene/things/:thingId', 'DELETE /api/scene/things/:thingId'),
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/scene/venues/:venueId',
    'GET /api/scene/venues/:venueId/drawings',
    'PUT /api/scene/venues/:venueId/drawings',
    'POST /api/scene/venues/:venueId/kitchen-link',
    'PUT /api/scene/venues/:venueId/links',
    'DELETE /api/scene/venues/:venueId/plan',
    'GET /api/scene/venues/:venueId/plan',
    'PUT /api/scene/venues/:venueId/plan',
    'GET /api/scene/venues/:venueId/plan/versions',
    'GET /api/scene/venues/:venueId/plan/versions/:versionId',
    'GET /api/scene/venues/:venueId/screen-choices',
    'POST /api/scene/venues/:venueId/screens',
    'GET /api/scene/venues/:venueId/screens/:id',
    'PUT /api/scene/venues/:venueId/screens/:id',
    'POST /api/scene/venues/:venueId/seat',
    'POST /api/scene/venues/:venueId/seat/off',
    'PUT /api/scene/venues/:venueId/crew',
    'POST /api/scene/venues/:venueId/crew/beat',
  ),
}
