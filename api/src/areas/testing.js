// src/areas/testing.js
//
// The testing area's route plugins (docs/claude/areas/testing.md). app.js
// registers every area file's routes, each as app.register(plugin, options).

import testingRoutes from '../routes/testing.js'

export const routes = [
  // The Testing page's Tests tab, platform admins only (migration 373)
  [testingRoutes, { prefix: '/api/platform/testing' }],
]
