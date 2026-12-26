// src/venueAccess/menus.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group, later } from './answers.js'

export const answers = {
  // The database gives a limited person only their venues.
  ...open(
    'GET /api/menu-times/menus/:menuId',
    'GET /api/menu-times/venues/:venueId',
    'GET /api/menus',
    'GET /api/menus/:id',
    'GET /api/menus/:id/allergens',
    'GET /api/menus/:id/design',
    'GET /api/menus/:id/publish',
    'GET /api/menus/allergen-notice',
    'GET /api/menus/allergens/unpublished',
    'GET /api/menus/dietary/all',
    'GET /api/menus/print-designs',
    'GET /api/menus/translations',
    'GET /api/menus/variant-groups',
    'GET /api/menus/word',
  ),
  // Changes something every venue shares.
  ...group(
    'POST /api/ai/menu-designs/:menuId/words',
    'PUT /api/menu-times/venues/:venueId',
    'POST /api/menus',
    'DELETE /api/menus/:id',
    'PATCH /api/menus/:id',
    'PUT /api/menus/:id/allergens',
    'POST /api/menus/:id/designs',
    'DELETE /api/menus/:id/designs/:designId',
    'PUT /api/menus/:id/designs/:designId',
    'POST /api/menus/:id/duplicate',
    'PUT /api/menus/:id/items/:itemId/calories',
    'POST /api/menus/:id/preview-link',
    'PUT /api/menus/:id/print-design',
    'POST /api/menus/:id/publish',
    'DELETE /api/menus/:id/releases/:releaseId',
    'POST /api/menus/:id/releases/:releaseId/restore',
    'PUT /api/menus/allergen-notice',
    'POST /api/menus/allergens/publish',
    'POST /api/menus/dietary',
    'DELETE /api/menus/dietary/:id',
    'PATCH /api/menus/dietary/:id',
    'POST /api/menus/dietary/:id/merge',
    'PATCH /api/menus/dietary/reorder',
    'POST /api/menus/dietary/standard-allergens',
    'POST /api/menus/seed/:slug',
    'PUT /api/menus/translations',
    'POST /api/menus/translations/ai',
    'POST /api/menus/variant-groups',
    'DELETE /api/menus/variant-groups/:id',
    'PATCH /api/menus/variant-groups/:id',
    'POST /api/menus/variant-groups/:id/copy',
    'PUT /api/menus/word',
  ),
  // Not ready for a limited person: refused.
  ...later(
    'POST /api/deliveroo/read',
    'GET /api/deliveroo/venues/:venueId',
    'PUT /api/deliveroo/venues/:venueId/links',
    'PUT /api/deliveroo/venues/:venueId/settings',
    'POST /api/deliveroo/xlsx',
  ),
}
