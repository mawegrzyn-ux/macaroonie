// src/areas/work.js
//
// The How we work area's route plugins (docs/claude/areas/work.md). app.js
// registers every area file's routes.

import workRoutes from '../routes/work.js'
import workDraftRoutes from '../routes/workDraft.js'

export const routes = [
  [workRoutes, { prefix: '/api/work' }],
  [workDraftRoutes, { prefix: '/api/ai/work' }],
]
