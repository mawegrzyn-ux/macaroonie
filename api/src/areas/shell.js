// src/areas/shell.js
//
// The shell area's route plugins (docs/claude/areas/shell.md). app.js
// registers every area file's routes, each as app.register(plugin, options),
// after the infrastructure (docs/PARALLEL_WORK.md 3.5). Fastify routes don't
// depend on their order, so the files need none.

import navRoutes from '../routes/nav.js'
import opsRoutes from '../routes/ops.js'
import noticesRoutes from '../routes/notices.js'
import usageRoutes from '../routes/usage.js'
import pinsRoutes from '../routes/pins.js'
import reminderRoutes from '../routes/reminders.js'
import suggestionRoutes from '../routes/suggestions.js'
import businessDetailsRoutes from '../routes/businessDetails.js'
import officeLookRoutes from '../routes/officeLook.js'

export const routes = [
  [navRoutes, { prefix: '/api/nav' }],
  [opsRoutes, { prefix: '/api/ops' }],
  [noticesRoutes, { prefix: '/api/notices' }],
  [usageRoutes, { prefix: '/api/usage' }],
  [pinsRoutes, { prefix: '/api/pins' }],
  // A person's own reminders (migration 453)
  [reminderRoutes, { prefix: '/api/reminders' }],
  [suggestionRoutes, { prefix: '/api/suggestions' }],
  [businessDetailsRoutes, { prefix: '/api/business-details' }],
  [officeLookRoutes, { prefix: '/api/office-look' }],
]
