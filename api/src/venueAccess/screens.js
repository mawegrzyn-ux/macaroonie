// src/venueAccess/screens.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/screens/designs',
    'GET /api/screens/designs/:id',
    'GET /api/screens/menu-data',
    'GET /api/screens/playlists',
    'GET /api/screens/screens',
    'POST /api/screens/screens',
    'DELETE /api/screens/screens/:id',
    'PATCH /api/screens/screens/:id',
    'POST /api/screens/screens/:id/identify',
    'POST /api/screens/screens/:id/reload',
    'POST /api/screens/screens/claim',
    'PATCH /api/screens/screens/reorder',
    'GET /api/screens/walls',
    'POST /api/screens/walls',
    'DELETE /api/screens/walls/:id',
    'PUT /api/screens/walls/:id',
    'POST /api/screens/screens/show',
    'GET /api/screens/screens/:id/plays',
    'GET /api/screens/messages',
    'POST /api/screens/messages',
    'DELETE /api/screens/messages/:messageId',
    // Their venue's own boards and playlists: the database refuses the group's.
    'POST /api/screens/designs',
    'POST /api/screens/designs/media',
    'DELETE /api/screens/designs/:id',
    'PUT /api/screens/designs/:id',
    'POST /api/screens/playlists',
    'DELETE /api/screens/playlists/:id',
    'PUT /api/screens/playlists/:id',
  ),
  // Changes something every venue shares.
  ...group(
    'POST /api/ai/screen-designs/:id/words',
  ),
}
