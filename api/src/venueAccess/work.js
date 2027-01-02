// src/venueAccess/work.js: what the area's routes do for someone limited to certain
// venues (index.js says what each answer means).

import { open, group } from './answers.js'

export const answers = {
  // The group's book: everyone who reads recipes reads it. Nothing in it is a venue's.
  ...open(
    'GET /api/work',
    'GET /api/work/stations',
    'GET /api/work/stations/:workStationId',
    'GET /api/work/recipes/:recipeId',
    'GET /api/work/own/:workId',
  ),
  // Changes something every venue shares.
  ...group(
    'PUT /api/work/stations',
    'PUT /api/work/stations/:workStationId',
    'PUT /api/work/recipes/:recipeId',
    'DELETE /api/work/recipes/:recipeId',
    'POST /api/work/own',
    'PUT /api/work/own/:workId',
    'DELETE /api/work/own/:workId',
    'POST /api/ai/work/recipes/:recipeId/draft',
  ),
}
